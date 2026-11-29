import crypto from 'crypto';
import type Redis from 'ioredis';
import { createRedisSubscriber, getRedisClient, redisKey } from '../system/redis/client';

export type ApprovalMode = 'off' | 'side_effects' | 'all';

export interface ApprovalDecision {
  approved: boolean;
  note?: string;
}

interface PendingApprovalEntry {
  id: string;
  userId: string;
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
  createdAt: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (decision: ApprovalDecision) => void;
}

const MAX_PENDING_APPROVALS = 500;
const MAX_PENDING_PER_USER = 20;

const LUA_CONSUME_APPROVAL = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return 'NOT_FOUND'
end
local data = cjson.decode(raw)
if data.userId ~= ARGV[1] then
  return 'FORBIDDEN'
end
redis.call('DEL', KEYS[1])
redis.call('PUBLISH', KEYS[2], ARGV[2])
return 'OK'
`;

declare global {
  // eslint-disable-next-line no-var
  var _pendingToolApprovals: Map<string, PendingApprovalEntry> | undefined;
  // eslint-disable-next-line no-var
  var _approvalSubscriber: Redis | null | undefined;
  // eslint-disable-next-line no-var
  var _approvalChannelHandlers: Map<string, (decision: ApprovalDecision) => void> | undefined;
}

function getApprovalMap(): Map<string, PendingApprovalEntry> {
  if (!global._pendingToolApprovals) {
    global._pendingToolApprovals = new Map<string, PendingApprovalEntry>();
  }
  return global._pendingToolApprovals;
}

function getChannelHandlers(): Map<string, (decision: ApprovalDecision) => void> {
  if (!global._approvalChannelHandlers) {
    global._approvalChannelHandlers = new Map<string, (decision: ApprovalDecision) => void>();
  }
  return global._approvalChannelHandlers;
}

function getSharedApprovalSubscriber(): Redis | null {
  if (global._approvalSubscriber) {
    return global._approvalSubscriber;
  }
  const sub = createRedisSubscriber();
  if (!sub) return null;

  sub.on('message', (channel: string, message: string) => {
    const handler = getChannelHandlers().get(channel);
    if (!handler) return;
    try {
      const parsed = JSON.parse(message) as Partial<ApprovalDecision>;
      handler({
        approved: Boolean(parsed.approved),
        note: typeof parsed.note === 'string' ? parsed.note : undefined,
      });
    } catch {
      handler({ approved: false, note: 'Invalid approval payload' });
    }
  });

  global._approvalSubscriber = sub;
  return sub;
}

const SIDE_EFFECT_BUILTIN_TOOLS = new Set(['run_linux_sandbox', 'run_python_sandbox']);

const SIDE_EFFECT_MCP_RE =
  /(?:^|_)(?:order|trade|buy|sell|execute|transfer|withdraw|deposit|cancel|close|delete|remove|drop|write|create|update|send|post|dispatch|modify)(?:_|$)/i;

/**
 * Determines whether executing `toolName` requires interactive user approval under `mode`.
 */
export function doesToolRequireApproval(params: {
  toolName: string;
  mode: ApprovalMode;
  explicitRequiresApproval?: boolean;
}): boolean {
  const { toolName, mode, explicitRequiresApproval } = params;
  if (mode === 'off') return false;
  if (mode === 'all') return true;

  if (typeof explicitRequiresApproval === 'boolean') {
    return explicitRequiresApproval;
  }

  const lower = (toolName || '').trim().toLowerCase();
  if (SIDE_EFFECT_BUILTIN_TOOLS.has(lower)) return true;
  return SIDE_EFFECT_MCP_RE.test(lower);
}

export function createPendingApproval(params: {
  userId: string;
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
}): { approvalId: string; promise: Promise<ApprovalDecision> } {
  const map = getApprovalMap();
  const approvalId = `apr_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const callerUserId = (params.userId || 'default').trim() || 'default';
  const timeoutMs = params.timeoutMs ?? 120_000;

  // Enforce global & per-user caps to prevent unbounded memory accumulation
  let userPendingCount = 0;
  for (const entry of map.values()) {
    if (entry.userId === callerUserId) userPendingCount += 1;
  }
  if (map.size >= MAX_PENDING_APPROVALS || userPendingCount >= MAX_PENDING_PER_USER) {
    return {
      approvalId,
      promise: Promise.resolve({
        approved: false,
        note: 'Too many pending tool approvals. Resolve existing requests first.',
      }),
    };
  }

  const redis = getRedisClient();
  const metaKey = redisKey('approval', approvalId);
  const channelKey = redisKey('approval_ch', approvalId);

  let settled = false;
  const promise = new Promise<ApprovalDecision>((resolve) => {
    const cleanup = () => {
      map.delete(approvalId);
      params.signal?.removeEventListener('abort', onAbort);
      getChannelHandlers().delete(channelKey);
      const sub = global._approvalSubscriber;
      if (sub) {
        sub.unsubscribe(channelKey).catch(() => {});
      }
      if (redis) {
        redis.del(metaKey).catch(() => {});
      }
    };

    const finish = (decision: ApprovalDecision) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(decision);
    };

    const onAbort = () => {
      finish({ approved: false, note: 'Execution aborted by client.' });
    };

    const timer = setTimeout(() => {
      finish({
        approved: false,
        note: `Tool approval timed out after ${Math.round(timeoutMs / 1000)}s.`,
      });
    }, timeoutMs);
    timer.unref?.();

    if (params.signal?.aborted) {
      finish({ approved: false, note: 'Execution aborted by client.' });
      return;
    }

    params.signal?.addEventListener('abort', onAbort, { once: true });

    map.set(approvalId, {
      id: approvalId,
      userId: callerUserId,
      sessionId: params.sessionId || 'ephemeral',
      tool: params.tool,
      input: params.input,
      createdAt: Date.now(),
      timer,
      resolve: finish,
    });

    if (redis) {
      const sub = getSharedApprovalSubscriber();
      if (sub) {
        getChannelHandlers().set(channelKey, finish);
        void (async () => {
          try {
            if (sub.status === 'wait') {
              await sub.connect();
            }
            await sub.subscribe(channelKey);
            if (redis.status === 'wait') {
              await redis.connect();
            }
            await redis.set(
              metaKey,
              JSON.stringify({
                id: approvalId,
                userId: callerUserId,
                sessionId: params.sessionId || 'ephemeral',
                tool: params.tool,
                createdAt: Date.now(),
              }),
              'PX',
              timeoutMs
            );
          } catch {
            // Local fallback remains active if Redis publish/subscribe fails
          }
        })();
      }
    }
  });

  return { approvalId, promise };
}

export function resolvePendingApproval(params: {
  approvalId: string;
  userId: string;
  approved: boolean;
  note?: string;
}): 'resolved' | 'not_found' | 'forbidden' {
  const map = getApprovalMap();
  const entry = map.get(params.approvalId.trim());
  if (!entry) return 'not_found';

  const caller = (params.userId || 'default').trim() || 'default';
  if (entry.userId !== caller) {
    return 'forbidden';
  }

  entry.resolve({
    approved: Boolean(params.approved),
    note: typeof params.note === 'string' ? params.note.trim() : undefined,
  });
  return 'resolved';
}

/**
 * Resolves a pending HITL approval across single-instance memory or multi-instance Redis Pub/Sub.
 */
export async function resolvePendingApprovalAsync(params: {
  approvalId: string;
  userId: string;
  approved: boolean;
  note?: string;
}): Promise<'resolved' | 'not_found' | 'forbidden'> {
  const localOutcome = resolvePendingApproval(params);
  if (localOutcome !== 'not_found') {
    return localOutcome;
  }

  const redis = getRedisClient();
  if (!redis) return 'not_found';

  const cleanId = params.approvalId.trim();
  const caller = (params.userId || 'default').trim() || 'default';
  const metaKey = redisKey('approval', cleanId);
  const channelKey = redisKey('approval_ch', cleanId);
  const decisionPayload = JSON.stringify({
    approved: Boolean(params.approved),
    ...(typeof params.note === 'string' && params.note.trim() ? { note: params.note.trim() } : {}),
  });

  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const luaResult = await redis.eval(
      LUA_CONSUME_APPROVAL,
      2,
      metaKey,
      channelKey,
      caller,
      decisionPayload
    );
    if (luaResult === 'OK') return 'resolved';
    if (luaResult === 'FORBIDDEN') return 'forbidden';
    return 'not_found';
  } catch {
    return 'not_found';
  }
}
