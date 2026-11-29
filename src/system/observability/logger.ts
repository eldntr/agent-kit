import { AsyncLocalStorage } from 'node:async_hooks';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface RequestLogContext {
  requestId?: string;
  userId?: string;
  sessionId?: string;
  method?: string;
  path?: string;
}

const LOG_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

declare global {
  // eslint-disable-next-line no-var
  var _agentKitLogContextStorage: AsyncLocalStorage<RequestLogContext> | undefined;
}

function getContextStorage(): AsyncLocalStorage<RequestLogContext> {
  if (!global._agentKitLogContextStorage) {
    global._agentKitLogContextStorage = new AsyncLocalStorage<RequestLogContext>();
  }
  return global._agentKitLogContextStorage;
}

/**
 * Executes `fn` inside an async context carrying `requestId`, `userId`, and `sessionId`
 * across all repository, orchestrator, MCP, and sandbox calls.
 */
export function runWithRequestContext<T>(ctx: RequestLogContext, fn: () => T): T {
  const storage = getContextStorage();
  const parent = storage.getStore() || {};
  return storage.run({ ...parent, ...ctx }, fn);
}

/**
 * Returns the active request log context if running inside `runWithRequestContext`.
 */
export function getRequestContext(): RequestLogContext | undefined {
  return getContextStorage().getStore();
}

/**
 * Mutates fields (such as `userId` or `sessionId`) on the current active log context.
 */
export function setRequestLogFields(patch: Partial<RequestLogContext>): void {
  const store = getContextStorage().getStore();
  if (!store) return;
  if (patch.requestId !== undefined) store.requestId = patch.requestId;
  if (patch.userId !== undefined) store.userId = patch.userId;
  if (patch.sessionId !== undefined) store.sessionId = patch.sessionId;
  if (patch.method !== undefined) store.method = patch.method;
  if (patch.path !== undefined) store.path = patch.path;
}

function minLogLevel(): LogLevel {
  const raw = (process.env.LOG_LEVEL || 'info').trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') {
    return raw;
  }
  return 'info';
}

function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return {
      name: err.name,
      message: err.message,
      ...(err.stack ? { stack: err.stack } : {}),
    };
  }
  return { message: String(err) };
}

function emitLog(level: LogLevel, msg: string, fields?: Record<string, unknown>): void {
  if (LOG_PRIORITY[level] < LOG_PRIORITY[minLogLevel()]) {
    return;
  }

  const ctx = getRequestContext();
  const payload: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    msg,
    ...(ctx?.requestId ? { request_id: ctx.requestId } : {}),
    ...(ctx?.userId ? { user_id: ctx.userId } : {}),
    ...(ctx?.sessionId ? { session_id: ctx.sessionId } : {}),
    ...(ctx?.method ? { method: ctx.method } : {}),
    ...(ctx?.path ? { path: ctx.path } : {}),
  };

  if (fields) {
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) continue;
      payload[k] = k === 'err' || k === 'error' ? (v instanceof Error ? serializeError(v) : v) : v;
    }
  }

  const line = JSON.stringify(payload);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => emitLog('debug', msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => emitLog('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => emitLog('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => emitLog('error', msg, fields),
};
