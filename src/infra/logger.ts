import { AsyncLocalStorage } from 'node:async_hooks';
import pino, { type DestinationStream, type Logger as PinoLogger } from 'pino';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface RequestLogContext {
  requestId?: string;
  userId?: string;
  sessionId?: string;
  method?: string;
  path?: string;
}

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

const REDACT_PATHS = [
  'password',
  'token',
  'secret',
  'apiKey',
  'api_key',
  'authorization',
  '*.password',
  '*.token',
  '*.secret',
  '*.apiKey',
  '*.api_key',
  '*.authorization',
];

function createPinoInstance(destination?: DestinationStream): PinoLogger {
  const options: pino.LoggerOptions = {
    level: minLogLevel(),
    base: undefined,
    timestamp: () => `,"ts":"${new Date().toISOString()}"`,
    formatters: {
      level: (label) => ({ level: label }),
    },
    serializers: {
      err: pino.stdSerializers.err,
      error: pino.stdSerializers.err,
    },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    mixin: () => {
      const ctx = getRequestContext();
      if (!ctx) return {};
      return {
        ...(ctx.requestId ? { request_id: ctx.requestId } : {}),
        ...(ctx.userId ? { user_id: ctx.userId } : {}),
        ...(ctx.sessionId ? { session_id: ctx.sessionId } : {}),
        ...(ctx.method ? { method: ctx.method } : {}),
        ...(ctx.path ? { path: ctx.path } : {}),
      };
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

let activePino = createPinoInstance();

/**
 * Overrides the Pino destination stream (intended for unit/integration tests).
 */
export function setLogDestination(dest?: DestinationStream): void {
  activePino = createPinoInstance(dest);
}

function emitLog(level: LogLevel, msg: string, fields?: Record<string, unknown>): void {
  const targetLevel = minLogLevel();
  if (activePino.level !== targetLevel) {
    activePino.level = targetLevel;
  }

  const payload: Record<string, unknown> = {};
  if (fields) {
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) payload[k] = v;
    }
  }
  activePino[level](payload, msg);
}

export const logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => emitLog('debug', msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => emitLog('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => emitLog('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => emitLog('error', msg, fields),
};
