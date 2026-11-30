import crypto from 'node:crypto';
import type { AutomationTriggerSource } from '../db/automation-repo';
import { logger } from '../observability/logger';
import { getRedisClient, isRedisConfigured, redisKey } from '../redis/client';

export interface AutomationJobPayload {
  jobId: string;
  type: 'automation.run';
  automationId: string;
  userId: string;
  prompt: string;
  triggerSource: AutomationTriggerSource;
  body?: Record<string, any>;
  enqueuedAt: string;
  attempt: number;
}

export interface StreamRedisLike {
  status?: string;
  connect?: () => Promise<unknown>;
  xadd: (...args: Array<string | number>) => Promise<string | null>;
  xgroup: (...args: Array<string | number>) => Promise<unknown>;
  xreadgroup: (...args: Array<string | number>) => Promise<unknown>;
  xack: (key: string, group: string, ...ids: string[]) => Promise<number>;
}

const DEFAULT_STREAM = 'queue:automations';
const DEFAULT_DLQ_STREAM = 'queue:automations:dlq';
const DEFAULT_GROUP = 'automation_workers';
const DEFAULT_MAX_RETRIES = 3;

export function isQueueWorkerMode(): boolean {
  return process.env.QUEUE_MODE?.trim().toLowerCase() === 'redis' && isRedisConfigured();
}

export function getAutomationStreamKeys(): {
  stream: string;
  dlq: string;
  group: string;
} {
  return {
    stream: redisKey(DEFAULT_STREAM),
    dlq: redisKey(DEFAULT_DLQ_STREAM),
    group: process.env.QUEUE_CONSUMER_GROUP?.trim() || DEFAULT_GROUP,
  };
}

async function ensureConnected(redis: StreamRedisLike): Promise<void> {
  if (redis.status === 'wait' && typeof redis.connect === 'function') {
    await redis.connect();
  }
}

export async function ensureConsumerGroup(
  redis: StreamRedisLike,
  streamKey: string,
  groupName: string
): Promise<void> {
  await ensureConnected(redis);
  try {
    await redis.xgroup('CREATE', streamKey, groupName, '0', 'MKSTREAM');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('BUSYGROUP')) {
      throw err;
    }
  }
}

export async function enqueueAutomationJob(
  input: Omit<AutomationJobPayload, 'jobId' | 'enqueuedAt' | 'attempt'> & {
    jobId?: string;
    attempt?: number;
  },
  options?: {
    redis?: StreamRedisLike | null;
    inlineFallback?: (payload: AutomationJobPayload) => Promise<void>;
    streamKey?: string;
  }
): Promise<{ mode: 'redis' | 'inline'; jobId: string; streamId?: string | null }> {
  const payload: AutomationJobPayload = {
    jobId: input.jobId || `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    type: input.type,
    automationId: input.automationId,
    userId: input.userId,
    prompt: input.prompt,
    triggerSource: input.triggerSource,
    body: input.body,
    enqueuedAt: new Date().toISOString(),
    attempt: input.attempt ?? 0,
  };

  const redis =
    options?.redis !== undefined
      ? options.redis
      : isQueueWorkerMode()
        ? (getRedisClient() as StreamRedisLike | null)
        : null;

  if (redis) {
    await ensureConnected(redis);
    const streamKey = options?.streamKey || getAutomationStreamKeys().stream;
    const streamId = await redis.xadd(
      streamKey,
      'MAXLEN',
      '~',
      10_000,
      '*',
      'payload',
      JSON.stringify(payload)
    );
    return { mode: 'redis', jobId: payload.jobId, streamId };
  }

  if (options?.inlineFallback) {
    await options.inlineFallback(payload);
  }
  return { mode: 'inline', jobId: payload.jobId };
}

function parseStreamEntryFields(fields: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(fields)) return out;
  for (let i = 0; i + 1 < fields.length; i += 2) {
    out[String(fields[i])] = String(fields[i + 1]);
  }
  return out;
}

export interface ProcessBatchResult {
  processed: number;
  succeeded: number;
  retried: number;
  deadLettered: number;
}

/**
 * Reads up to `count` jobs from a Redis Stream consumer group, processes each handler,
 * retries failures up to `maxRetries`, and routes exhausted jobs to the DLQ stream.
 */
export async function processAutomationStreamBatch(
  redis: StreamRedisLike,
  handler: (job: AutomationJobPayload) => Promise<void>,
  options?: {
    streamKey?: string;
    dlqKey?: string;
    groupName?: string;
    consumerName?: string;
    count?: number;
    blockMs?: number;
    maxRetries?: number;
  }
): Promise<ProcessBatchResult> {
  const keys = getAutomationStreamKeys();
  const streamKey = options?.streamKey || keys.stream;
  const dlqKey = options?.dlqKey || keys.dlq;
  const groupName = options?.groupName || keys.group;
  const consumerName = options?.consumerName || `worker_${process.pid}`;
  const count = Math.max(1, options?.count ?? 5);
  const blockMs = Math.max(0, options?.blockMs ?? 2000);
  const maxRetries = Math.max(0, options?.maxRetries ?? DEFAULT_MAX_RETRIES);

  await ensureConsumerGroup(redis, streamKey, groupName);

  const rawReply = (await redis.xreadgroup(
    'GROUP',
    groupName,
    consumerName,
    'COUNT',
    count,
    'BLOCK',
    blockMs,
    'STREAMS',
    streamKey,
    '>'
  )) as Array<[string, Array<[string, string[]]>]> | null;

  const summary: ProcessBatchResult = {
    processed: 0,
    succeeded: 0,
    retried: 0,
    deadLettered: 0,
  };

  if (!Array.isArray(rawReply) || rawReply.length === 0) {
    return summary;
  }

  for (const [, entries] of rawReply) {
    if (!Array.isArray(entries)) continue;
    for (const [entryId, rawFields] of entries) {
      summary.processed += 1;
      const fields = parseStreamEntryFields(rawFields);
      let job: AutomationJobPayload | null = null;
      try {
        job = JSON.parse(fields.payload || '{}') as AutomationJobPayload;
      } catch (err) {
        logger.error('Malformed job payload in Redis stream; routing to DLQ', { entryId, err });
        await redis.xadd(
          dlqKey,
          'MAXLEN',
          '~',
          5_000,
          '*',
          'original_id',
          entryId,
          'error',
          'Malformed JSON payload',
          'raw',
          fields.payload || ''
        );
        await redis.xack(streamKey, groupName, entryId);
        summary.deadLettered += 1;
        continue;
      }

      try {
        await handler(job);
        await redis.xack(streamKey, groupName, entryId);
        summary.succeeded += 1;
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const nextAttempt = (job.attempt ?? 0) + 1;

        if (nextAttempt <= maxRetries) {
          await redis.xadd(
            streamKey,
            'MAXLEN',
            '~',
            10_000,
            '*',
            'payload',
            JSON.stringify({ ...job, attempt: nextAttempt, lastError: errMsg })
          );
          await redis.xack(streamKey, groupName, entryId);
          summary.retried += 1;
          logger.warn('Automation job failed; re-queued for retry', {
            jobId: job.jobId,
            attempt: nextAttempt,
            maxRetries,
            err: errMsg,
          });
        } else {
          await redis.xadd(
            dlqKey,
            'MAXLEN',
            '~',
            5_000,
            '*',
            'job_id',
            job.jobId,
            'error',
            errMsg,
            'payload',
            JSON.stringify(job)
          );
          await redis.xack(streamKey, groupName, entryId);
          summary.deadLettered += 1;
          logger.error('Automation job exceeded maxRetries; moved to DLQ', {
            jobId: job.jobId,
            attempts: nextAttempt,
            err: errMsg,
          });
        }
      }
    }
  }

  return summary;
}

/**
 * Long-running consumer loop for worker processes. Stops cleanly when `signal` aborts.
 */
export async function consumeAutomationJobs(
  handler: (job: AutomationJobPayload) => Promise<void>,
  options?: {
    signal?: AbortSignal;
    consumerName?: string;
    blockMs?: number;
    maxRetries?: number;
  }
): Promise<void> {
  const redis = getRedisClient() as StreamRedisLike | null;
  if (!redis) {
    throw new Error('REDIS_URL must be configured to run the standalone queue worker.');
  }

  while (!options?.signal?.aborted) {
    try {
      await processAutomationStreamBatch(redis, handler, {
        consumerName: options?.consumerName,
        blockMs: options?.blockMs ?? 2000,
        maxRetries: options?.maxRetries ?? DEFAULT_MAX_RETRIES,
      });
    } catch (err) {
      if (options?.signal?.aborted) break;
      logger.error('Queue worker batch error', { err });
      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
    }
  }
}
