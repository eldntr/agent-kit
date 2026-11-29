import { appConfig } from '../config/env';
import { AutomationRepository } from '../db/automation-repo';
import { executeAutomationRun } from './executor';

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

function parseCronToken(
  token: string,
  min: number,
  max: number,
  isDow: boolean
): number[] | null {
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
 * Checks whether a 5-field cron expression matches the given `date` (down to minute precision).
 */
export function matchesCronExpression(
  expr: string,
  date: Date = new Date()
): boolean {
  const specs = parseCronExpression(expr);
  if (!specs) return false;

  const minute = date.getMinutes();
  const hour = date.getHours();
  const dom = date.getDate();
  const month = date.getMonth() + 1;
  const dow = date.getDay();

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
 * Formats a minute-resolution key (`YYYY-MM-DDTHH:mm` local time) for run deduplication.
 */
export function formatCronMinuteKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join(
      '-'
    ) + `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

interface SchedulerState {
  running: boolean;
  ticking: boolean;
  tickIntervalMs: number;
  lastTickAt: string | null;
  lastRunMinuteByAuto: Map<string, string>;
  activeRuns: Set<string>;
  timer: ReturnType<typeof setInterval> | null;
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
      tickIntervalMs: appConfig.scheduler.tickIntervalMs,
      lastTickAt: null,
      lastRunMinuteByAuto: new Map<string, string>(),
      activeRuns: new Set<string>(),
      timer: null,
    };
  }
  return global._automationSchedulerState;
}

/**
 * Evaluates all active scheduled automations against `now` and triggers due jobs once per minute.
 */
export async function runSchedulerTick(now: Date = new Date()): Promise<number> {
  const state = getState();
  if (state.ticking) return 0;

  state.ticking = true;
  state.lastTickAt = now.toISOString();
  let triggered = 0;

  try {
    const minuteKey = formatCronMinuteKey(now);
    const scheduled = await AutomationRepository.listScheduledAutomations();

    for (const [autoId, recordedKey] of state.lastRunMinuteByAuto.entries()) {
      if (recordedKey !== minuteKey) {
        state.lastRunMinuteByAuto.delete(autoId);
      }
    }

    for (const auto of scheduled) {
      if (!auto.schedule_cron || !matchesCronExpression(auto.schedule_cron, now)) {
        continue;
      }

      if (state.lastRunMinuteByAuto.get(auto.id) === minuteKey) {
        continue;
      }

      if (state.activeRuns.has(auto.id)) {
        continue;
      }

      state.lastRunMinuteByAuto.set(auto.id, minuteKey);
      state.activeRuns.add(auto.id);
      triggered += 1;

      const prompt =
        auto.schedule_prompt ||
        auto.description ||
        `Run scheduled automation '${auto.name}'.`;

      executeAutomationRun({
        automation: auto,
        prompt,
        userId: auto.user_id || 'default',
        triggerSource: 'cron',
        body: {
          metadata: { source: 'cron', cron: auto.schedule_cron, minute: minuteKey },
        },
      })
        .catch((err: any) => {
          console.error(
            `[Scheduler] Cron automation '${auto.slug}' failed:`,
            err?.message || err
          );
        })
        .finally(() => {
          state.activeRuns.delete(auto.id);
        });
    }
  } catch (err: any) {
    console.error('[Scheduler] Tick failed:', err?.message || err);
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
 * Stops the background scheduler timer cleanly.
 */
export function stopAutomationScheduler(): void {
  const state = getState();
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  state.running = false;
}

export function getSchedulerStatus() {
  const state = getState();
  return {
    enabled: appConfig.scheduler.enabled,
    running: state.running,
    tick_interval_ms: state.tickIntervalMs,
    last_tick_at: state.lastTickAt,
    active_runs: state.activeRuns.size,
  };
}
