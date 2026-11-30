import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  enqueueAutomationJob,
  processAutomationStreamBatch,
  type AutomationJobPayload,
  type StreamRedisLike,
} from '../../system/queue/job-queue';

function createMockStreamRedis(): StreamRedisLike & {
  streams: Map<string, Array<{ id: string; fields: string[] }>>;
  acked: Array<{ key: string; group: string; id: string }>;
} {
  let seq = 1;
  const streams = new Map<string, Array<{ id: string; fields: string[] }>>();
  const acked: Array<{ key: string; group: string; id: string }> = [];
  const groups = new Set<string>();
  const delivered = new Set<string>();

  return {
    streams,
    acked,
    xgroup: async (_cmd: any, key: any, group: any) => {
      const k = `${key}:${group}`;
      if (groups.has(k)) throw new Error('BUSYGROUP Consumer Group name already exists');
      groups.add(k);
      return 'OK';
    },
    xadd: async (key: any, ...rest: Array<string | number>) => {
      const starIdx = rest.indexOf('*');
      const kv = starIdx >= 0 ? rest.slice(starIdx + 1).map(String) : [];
      const id = `${Date.now()}-${seq++}`;
      const list = streams.get(String(key)) || [];
      list.push({ id, fields: kv });
      streams.set(String(key), list);
      return id;
    },
    xreadgroup: async (...args: Array<string | number>) => {
      const streamKey = String(args[args.length - 2]);
      const list = streams.get(streamKey) || [];
      const undelivered = list.filter((e) => !delivered.has(`${streamKey}:${e.id}`));
      if (undelivered.length === 0) return null;
      for (const e of undelivered) delivered.add(`${streamKey}:${e.id}`);
      return [[streamKey, undelivered.map((e) => [e.id, e.fields])]];
    },
    xack: async (key: string, group: string, ...ids: string[]) => {
      for (const id of ids) acked.push({ key, group, id });
      return ids.length;
    },
  };
}

describe('Redis Streams Job Queue', () => {
  it('enqueues to Redis stream and processes + acks jobs cleanly', async () => {
    const mockRedis = createMockStreamRedis();
    const res = await enqueueAutomationJob(
      {
        type: 'automation.run',
        automationId: 'auto_1',
        userId: 'alice',
        prompt: 'Check status',
        triggerSource: 'cron',
      },
      { redis: mockRedis, streamKey: 'test:stream' }
    );

    assert.equal(res.mode, 'redis');
    assert.ok(res.streamId);

    const handled: AutomationJobPayload[] = [];
    const batch = await processAutomationStreamBatch(
      mockRedis,
      async (job) => {
        handled.push(job);
      },
      { streamKey: 'test:stream', dlqKey: 'test:dlq', groupName: 'g1', blockMs: 0 }
    );

    assert.equal(batch.processed, 1);
    assert.equal(batch.succeeded, 1);
    assert.equal(handled[0].automationId, 'auto_1');
    assert.equal(mockRedis.acked.length, 1);
  });

  it('retries failed jobs up to maxRetries then moves to DLQ', async () => {
    const mockRedis = createMockStreamRedis();
    await enqueueAutomationJob(
      {
        type: 'automation.run',
        automationId: 'auto_fail',
        userId: 'bob',
        prompt: 'Fail always',
        triggerSource: 'webhook',
      },
      { redis: mockRedis, streamKey: 'test:stream' }
    );

    const first = await processAutomationStreamBatch(
      mockRedis,
      async () => {
        throw new Error('Temporary 503');
      },
      { streamKey: 'test:stream', dlqKey: 'test:dlq', groupName: 'g1', blockMs: 0, maxRetries: 1 }
    );
    assert.equal(first.retried, 1);
    assert.equal(first.deadLettered, 0);

    const second = await processAutomationStreamBatch(
      mockRedis,
      async () => {
        throw new Error('Still failing');
      },
      { streamKey: 'test:stream', dlqKey: 'test:dlq', groupName: 'g1', blockMs: 0, maxRetries: 1 }
    );
    assert.equal(second.retried, 0);
    assert.equal(second.deadLettered, 1);
    assert.equal(mockRedis.streams.get('test:dlq')?.length, 1);
  });

  it('falls back to inline execution when Redis queue mode is inactive', async () => {
    let inlineRan = false;
    const res = await enqueueAutomationJob(
      {
        type: 'automation.run',
        automationId: 'auto_inline',
        userId: 'default',
        prompt: 'Run inline',
        triggerSource: 'manual',
      },
      {
        redis: null,
        inlineFallback: async () => {
          inlineRan = true;
        },
      }
    );

    assert.equal(res.mode, 'inline');
    assert.equal(inlineRan, true);
  });
});
