import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MongoClient } from 'mongodb';
import Redis from 'ioredis';
import { withMcpTimeout } from '../../infra/llm-providers/mcp-client-manager';
import {
  ALL_MIGRATIONS,
  rollbackLastMigration,
  runPendingMigrations,
} from '../../infra/db/migrations';
import { logger, runWithRequestContext, setLogDestination } from '../../infra/logger';

describe('Resilience: MCP timeout cleanup, structured logger & live DB/Redis', () => {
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
    setLogDestination({
      write(line: string) {
        captured.push(line);
      },
    });

    try {
      runWithRequestContext({ requestId: 'req-trace-999', userId: 'alice' }, () => {
        logger.info('Audit trail test', {
          session_id: 'sess-1',
          apiKey: 'sk-secret-value',
        });
      });

      assert.equal(captured.length, 1);
      const parsed = JSON.parse(captured[0]) as Record<string, unknown>;
      assert.equal(parsed.level, 'info');
      assert.equal(parsed.msg, 'Audit trail test');
      assert.equal(parsed.request_id, 'req-trace-999');
      assert.equal(parsed.user_id, 'alice');
      assert.equal(parsed.session_id, 'sess-1');
      assert.equal(parsed.apiKey, '[REDACTED]');
    } finally {
      setLogDestination(undefined);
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
        assert.deepEqual(
          first.applied,
          ALL_MIGRATIONS.map((m) => m.id)
        );
        const second = await runPendingMigrations(db, ALL_MIGRATIONS);
        assert.deepEqual(second.applied, []);
        const rb = await rollbackLastMigration(db, ALL_MIGRATIONS);
        assert.equal(rb.rolledBack, ALL_MIGRATIONS[ALL_MIGRATIONS.length - 1]?.id);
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
