import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MongoClient } from 'mongodb';
import Redis from 'ioredis';
import { createPendingApproval, resolvePendingApproval } from '../../infra/redis/approval-broker';
import { withMcpTimeout } from '../../infra/llm-providers/mcp-client-manager';
import {
  ALL_MIGRATIONS,
  rollbackLastMigration,
  runPendingMigrations,
} from '../../infra/db/migrations';
import { logger, runWithRequestContext } from '../../infra/observability/logger';

describe('Resilience: HITL caps, MCP timeout cleanup, structured logger & live DB/Redis', () => {
  it('enforces per-user pending approval caps and cancels cleanly on AbortSignal', async () => {
    const controller = new AbortController();
    const { promise } = createPendingApproval({
      userId: 'abort-tester',
      sessionId: 'sess-abort',
      tool: 'run_linux_sandbox',
      input: { command: 'ls' },
      signal: controller.signal,
      timeoutMs: 10_000,
    });
    controller.abort();
    const abortedDecision = await promise;
    assert.equal(abortedDecision.approved, false);
    assert.ok(abortedDecision.note?.includes('aborted'));

    // Exceeding 20 pending approvals for one user must auto-reject without hanging
    const cleanupIds: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      const { approvalId } = createPendingApproval({
        userId: 'cap-user',
        sessionId: 'sess-cap',
        tool: 'run_python_sandbox',
        input: { i },
        timeoutMs: 10_000,
      });
      cleanupIds.push(approvalId);
    }

    const overflow = createPendingApproval({
      userId: 'cap-user',
      sessionId: 'sess-cap',
      tool: 'run_python_sandbox',
      input: { i: 21 },
      timeoutMs: 10_000,
    });
    const overflowDecision = await overflow.promise;
    assert.equal(overflowDecision.approved, false);
    assert.ok(overflowDecision.note?.includes('Too many pending'));

    for (const id of cleanupIds) {
      resolvePendingApproval({ approvalId: id, userId: 'cap-user', approved: false });
    }
  });

  it('closes late-resolving MCP clients when withMcpTimeout triggers before connect resolves', async () => {
    let closedLate = false;
    await assert.rejects(
      () =>
        withMcpTimeout(
          () =>
            new Promise((resolve) => {
              setTimeout(() => resolve({ id: 'late' }), 60);
            }),
          15,
          'Late MCP connect',
          undefined,
          () => {
            closedLate = true;
          }
        ),
      /timed out/
    );

    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(closedLate, true);
  });

  it('propagates request_id and user_id automatically via AsyncLocalStorage structured logger', () => {
    const captured: string[] = [];
    const origLog = console.log;
    console.log = (line?: unknown) => {
      captured.push(String(line || ''));
    };

    try {
      runWithRequestContext({ requestId: 'req-trace-999', userId: 'alice' }, () => {
        logger.info('Audit trail test', { session_id: 'sess-1' });
      });

      assert.equal(captured.length, 1);
      const parsed = JSON.parse(captured[0]) as Record<string, unknown>;
      assert.equal(parsed.level, 'info');
      assert.equal(parsed.msg, 'Audit trail test');
      assert.equal(parsed.request_id, 'req-trace-999');
      assert.equal(parsed.user_id, 'alice');
      assert.equal(parsed.session_id, 'sess-1');
    } finally {
      console.log = origLog;
    }
  });

  it('throws explicitly when rolling back an unknown migration', async () => {
    const fakeDb = {
      collection(name: string) {
        const docs =
          name === '_migrations'
            ? [{ id: '999_unknown', description: 'missing', applied_at: '2026-01-01T00:00:00Z' }]
            : [];
        return {
          async createIndex() {
            return 'idx';
          },
          async insertOne() {
            return { acknowledged: true };
          },
          async deleteOne() {
            return { deletedCount: 1 };
          },
          find() {
            return {
              sort() {
                return this;
              },
              async toArray() {
                return docs;
              },
            };
          },
        };
      },
    } as any;

    await assert.rejects(
      () => rollbackLastMigration(fakeDb, ALL_MIGRATIONS),
      /unknown migration '999_unknown'/
    );
  });

  const mongoTestUri = process.env.MONGODB_TEST_URI;
  const redisTestUrl = process.env.REDIS_TEST_URL;

  it('runs real MongoDB migrations + TTL indexes and Redis atomic operations when services are provided', {
    skip: !mongoTestUri && !redisTestUrl,
  }, async () => {
    if (mongoTestUri) {
      const client = new MongoClient(mongoTestUri, { serverSelectionTimeoutMS: 3000 });
      await client.connect();
      const dbName = `agent_kit_ci_test_${Date.now()}`;
      try {
        const db = client.db(dbName);
        const first = await runPendingMigrations(db, ALL_MIGRATIONS);
        assert.deepEqual(first.applied, ['001_initial_indexes', '002_query_indexes']);
        const second = await runPendingMigrations(db, ALL_MIGRATIONS);
        assert.deepEqual(second.applied, []);
        const rb = await rollbackLastMigration(db, ALL_MIGRATIONS);
        assert.equal(rb.rolledBack, '002_query_indexes');
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    }

    if (redisTestUrl) {
      const redis = new Redis(redisTestUrl, { maxRetriesPerRequest: 2, connectTimeout: 3000 });
      try {
        const pong = await redis.ping();
        assert.equal(pong, 'PONG');
        const k = `ci_test:${Date.now()}`;
        await redis.set(k, 'ok', 'EX', 10);
        assert.equal(await redis.get(k), 'ok');
        await redis.del(k);
      } finally {
        await redis.quit();
      }
    }
  });
});
