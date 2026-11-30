import crypto from 'node:crypto';
import { appConfig } from '../../infra/config/env';
import { AutomationRepository } from '../../infra/db/automation-repo';
import { closeDb, getDb } from '../../infra/db/connection';
import { logger } from '../../infra/observability/logger';
import { closeRedisClients, getRedisClient, redisKey } from '../../infra/redis/client';
import { enqueueAutomationJob, isQueueWorkerMode } from '../../infra/redis/job-queue';
import { executeAutomationRun } from '../use-cases/automations/run-automation';

interface CronFieldSpec {
  min: number;
  max: number;
  isWildcard: boolean;
  values: Set<number>;
}

const CRON_FIELD_LIMITS: Array<{ min: number; max: number }> = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12 },
  { min: 0, max: 6 },
];

const LUA_RELEASE_LOCK = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

function parseCronToken(token: string, min: number, max: number, isDow: boolean): number[] | null {
  const clean = token.trim();
  if (!clean) return null;

  const [rangePart, stepPart] = clean.split('/');
  if (clean.split('/').length > 2) return null;

  const step = stepPart === undefined ? 1 : Number(stepPart);
  if (!Number.isInteger(step) || step <= 0) return null;

  let start = min;
  let end = max;

  if (rangePart !== '*') {
    if (rangePart.includes('-')) {
      const bounds = rangePart.split('-');
      if (bounds.length !== 2) return null;
      const rawStart = Number(bounds[0]);
      const rawEnd = Number(bounds[1]);
      if (!Number.isInteger(rawStart) || !Number.isInteger(rawEnd)) return null;
      start = isDow && rawStart === 7 ? 0 : rawStart;
      end = isDow && rawEnd === 7 ? 6 : rawEnd;
      if (start > end) return null;
    } else {
      const exact = Number(rangePart);
      if (!Number.isInteger(exact)) return null;
      const normalized = isDow && exact === 7 ? 0 : exact;
      if (normalized < min || normalized > max) return null;
      if (stepPart === undefined) return [normalized];
      start = normalized;
      end = max;
    }
  }

  if (start < min || end > max) return null;

  const out: number[] = [];
  for (let v = start; v <= end; v += step) {
    out.push(v);
  }
  return out;
}

function parseCronField(
  field: string,
  min: number,
  max: number,
  isDow: boolean
): CronFieldSpec | null {
  const clean = field.trim();
  if (!clean) return null;

  const values = new Set<number>();
  for (const part of clean.split(',')) {
    const parsed = parseCronToken(part, min, max, isDow);
    if (!parsed || parsed.length === 0) return null;
    for (const v of parsed) values.add(v);
  }

  return {
    min,
    max,
    isWildcard: clean === '*',
    values,
  };
}

function parseCronExpression(expr: string): CronFieldSpec[] | null {
  const parts = String(expr || '')
    .trim()
    .split(/\s+/);
  if (parts.length !== 5) return null;

  const specs: CronFieldSpec[] = [];
  for (let i = 0; i < 5; i += 1) {
    const limits = CRON_FIELD_LIMITS[i];
    const parsed = parseCronField(parts[i], limits.min, limits.max, i === 4);
    if (!parsed) return null;
    specs.push(parsed);
  }
  return specs;
}

/**
 * Returns true if `expr` is a valid standard 5-field cron expression (`min hour dom mon dow`).
 */
export function isValidCronExpression(expr: string): boolean {
  return parseCronExpression(expr) !== null;
}

/**
 * Checks whether a 5-field cron expression matches `date` (evaluated in UTC by default).
 */
export function matchesCronExpression(
  expr: string,
  date: Date = new Date(),
  useUtc = true
): boolean {
  const specs = parseCronExpression(expr);
  if (!specs) return false;

  const minute = useUtc ? date.getUTCMinutes() : date.getMinutes();
  const hour = useUtc ? date.getUTCHours() : date.getHours();
  const dom = useUtc ? date.getUTCDate() : date.getDate();
  const month = (useUtc ? date.getUTCMonth() : date.getMonth()) + 1;
  const dow = useUtc ? date.getUTCDay() : date.getDay();

  const [minSpec, hourSpec, domSpec, monSpec, dowSpec] = specs;

  if (!minSpec.values.has(minute)) return false;
  if (!hourSpec.values.has(hour)) return false;
  if (!monSpec.values.has(month)) return false;

  if (!domSpec.isWildcard && !dowSpec.isWildcard) {
    return domSpec.values.has(dom) || dowSpec.values.has(dow);
  }

  return domSpec.values.has(dom) && dowSpec.values.has(dow);
}

/**
 * Formats a minute-resolution key (`YYYY-MM-DDTHH:mmZ` in UTC by default) for run deduplication.
 */
export function formatCronMinuteKey(date: Date = new Date(), useUtc = true): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (useUtc) {
    return (
      [date.getUTCFullYear(), pad(date.getUTCMonth() + 1), pad(date.getUTCDate())].join('-') +
      `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}Z`
    );
  }
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

async function acquireDistributedLock(
  lockKey: string,
  ttlMs: number,
  ownerToken: string
): Promise<boolean> {
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      const res = await redis.set(redisKey('lock', lockKey), ownerToken, 'PX', ttlMs, 'NX');
      return res === 'OK';
    } catch {
      // Fall back to MongoDB lock collection if Redis is unreachable
    }
  }

  try {
    const db = await getDb();
    const col = db.collection('_scheduler_locks');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);

    // Clear expired lock if TTL index has not swept yet
    await col.deleteOne({ key: lockKey, expires_at: { $lte: now } }).catch(() => {});

    try {
      await col.insertOne({
        key: lockKey,
        owner: ownerToken,
        expires_at: expiresAt,
        created_at: now.toISOString(),
      });
      return true;
    } catch (err: any) {
      if (err?.code === 11000) {
        return false;
      }
      return true;
    }
  } catch {
    // Allow local singleton execution if neither Redis nor Mongo lock storage is available
    return true;
  }
}

async function releaseDistributedLock(lockKey: string, ownerToken: string): Promise<void> {
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.eval(LUA_RELEASE_LOCK, 1, redisKey('lock', lockKey), ownerToken);
      return;
    } catch {
      // Fall through to Mongo cleanup if needed
    }
  }

  try {
    const db = await getDb();
    await db.collection('_scheduler_locks').deleteOne({ key: lockKey, owner: ownerToken });
  } catch {
    // Best-effort lock release; TTL ensures eventual recovery
  }
}

interface SchedulerState {
  running: boolean;
  ticking: boolean;
  stopping: boolean;
  tickIntervalMs: number;
  lastTickAt: string | null;
  lastRunMinuteByAuto: Map<string, string>;
  activeRuns: Set<string>;
  activePromises: Set<Promise<unknown>>;
  timer: ReturnType<typeof setInterval> | null;
  shutdownRegistered: boolean;
}

declare global {
  // eslint-disable-next-line no-var
  var _automationSchedulerState: SchedulerState | undefined;
}

function getState(): SchedulerState {
  if (!global._automationSchedulerState) {
    global._automationSchedulerState = {
      running: false,
      ticking: false,
      stopping: false,
      tickIntervalMs: appConfig.scheduler.tickIntervalMs,
      lastTickAt: null,
      lastRunMinuteByAuto: new Map<string, string>(),
      activeRuns: new Set<string>(),
      activePromises: new Set<Promise<unknown>>(),
      timer: null,
      shutdownRegistered: false,
    };
  }
  return global._automationSchedulerState;
}

/**
 * Evaluates all active scheduled automations against `now` (UTC),
 * enforces distributed multi-instance dedup/lease locks, concurrency cap, and run timeout.
 */
export async function runSchedulerTick(now: Date = new Date()): Promise<number> {
  const state = getState();
  if (state.ticking || state.stopping) return 0;

  state.ticking = true;
  state.lastTickAt = now.toISOString();
  let triggered = 0;

  try {
    const minuteKey = formatCronMinuteKey(now, true);
    const scheduled = await AutomationRepository.listScheduledAutomations();

    for (const [autoId, recordedKey] of state.lastRunMinuteByAuto.entries()) {
      if (recordedKey !== minuteKey) {
        state.lastRunMinuteByAuto.delete(autoId);
      }
    }

    for (const auto of scheduled) {
      if (state.stopping) break;
      if (state.activeRuns.size >= appConfig.scheduler.maxConcurrentRuns) {
        break;
      }

      if (!auto.schedule_cron || !matchesCronExpression(auto.schedule_cron, now, true)) {
        continue;
      }

      if (state.lastRunMinuteByAuto.get(auto.id) === minuteKey) {
        continue;
      }

      if (state.activeRuns.has(auto.id)) {
        continue;
      }

      const ownerToken = crypto.randomUUID();
      const dedupLockKey = `cron:dedup:${auto.id}:${minuteKey}`;
      const activeLockKey = `cron:active:${auto.id}`;
      const runTimeoutMs = appConfig.scheduler.runTimeoutMs;

      const acquiredDedup = await acquireDistributedLock(dedupLockKey, 120_000, ownerToken);
      if (!acquiredDedup) {
        state.lastRunMinuteByAuto.set(auto.id, minuteKey);
        continue;
      }

      const acquiredActive = await acquireDistributedLock(
        activeLockKey,
        runTimeoutMs + 30_000,
        ownerToken
      );
      if (!acquiredActive) {
        continue;
      }

      state.lastRunMinuteByAuto.set(auto.id, minuteKey);
      triggered += 1;

      const prompt =
        auto.schedule_prompt || auto.description || `Run scheduled automation '${auto.name}'.`;
      const cronBody = {
        metadata: { source: 'cron', cron: auto.schedule_cron, minute: minuteKey },
      };

      if (isQueueWorkerMode()) {
        await enqueueAutomationJob({
          type: 'automation.run',
          automationId: auto.id,
          userId: auto.user_id || 'default',
          prompt,
          triggerSource: 'cron',
          body: cronBody,
        }).catch((err: any) => {
          logger.error('Failed to enqueue scheduled automation job', {
            slug: auto.slug,
            automationId: auto.id,
            err,
          });
        });
        await releaseDistributedLock(activeLockKey, ownerToken);
        continue;
      }

      state.activeRuns.add(auto.id);

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => {
        controller.abort();
      }, runTimeoutMs);
      timeoutHandle.unref?.();

      const runPromise = executeAutomationRun({
        automation: auto,
        prompt,
        userId: auto.user_id || 'default',
        triggerSource: 'cron',
        body: cronBody,
        signal: controller.signal,
      })
        .catch((err: any) => {
          logger.error('Cron automation failed', { slug: auto.slug, automationId: auto.id, err });
        })
        .finally(async () => {
          clearTimeout(timeoutHandle);
          state.activeRuns.delete(auto.id);
          await releaseDistributedLock(activeLockKey, ownerToken);
        });

      state.activePromises.add(runPromise);
      void runPromise.finally(() => {
        state.activePromises.delete(runPromise);
      });
    }
  } catch (err: any) {
    logger.error('Scheduler tick failed', { err });
  } finally {
    state.ticking = false;
  }

  return triggered;
}

/**
 * Starts the global singleton cron scheduler timer (idempotent across HMR reloads).
 */
export function startAutomationScheduler(): boolean {
  if (!appConfig.scheduler.enabled) {
    return false;
  }

  const state = getState();
  state.stopping = false;
  if (state.timer) {
    state.running = true;
    return true;
  }

  state.tickIntervalMs = appConfig.scheduler.tickIntervalMs;
  state.running = true;

  const timer = setInterval(() => {
    void runSchedulerTick(new Date());
  }, state.tickIntervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  state.timer = timer;
  return true;
}

/**
 * Stops the background scheduler timer cleanly and drains active runs up to `drainTimeoutMs`.
 */
export async function stopAutomationScheduler(drainTimeoutMs = 5000): Promise<void> {
  const state = getState();
  state.stopping = true;
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  state.running = false;

  if (state.activePromises.size > 0) {
    await Promise.race([
      Promise.allSettled([...state.activePromises]),
      new Promise<void>((resolve) => setTimeout(resolve, drainTimeoutMs)),
    ]);
  }
}

/**
 * Registers idempotent SIGTERM/SIGINT shutdown hooks to drain scheduler and close DB/Redis.
 */
export function registerGracefulShutdown(): void {
  const state = getState();
  if (state.shutdownRegistered) return;
  state.shutdownRegistered = true;

  const handleSignal = () => {
    void (async () => {
      await stopAutomationScheduler(5000);
      await Promise.allSettled([
        import('../../infra/llm-providers/mcp-client-manager').then((m) =>
          m.closeAllMcpConnections()
        ),
        closeRedisClients(),
        closeDb(),
      ]);
    })();
  };

  process.once('SIGTERM', handleSignal);
  process.once('SIGINT', handleSignal);
}

export function getSchedulerStatus() {
  const state = getState();
  return {
    enabled: appConfig.scheduler.enabled,
    running: state.running,
    tick_interval_ms: state.tickIntervalMs,
    max_concurrent_runs: appConfig.scheduler.maxConcurrentRuns,
    last_tick_at: state.lastTickAt,
    active_runs: state.activeRuns.size,
  };
}
