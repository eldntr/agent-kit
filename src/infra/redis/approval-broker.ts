import crypto from 'node:crypto';
import type Redis from 'ioredis';
import { createRedisSubscriber, getRedisClient, redisKey } from './client';

export interface BrokerApprovalDecision {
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
  resolve: (decision: BrokerApprovalDecision) => void;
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
  var _approvalChannelHandlers: Map<string, (decision: BrokerApprovalDecision) => void> | undefined;
}

function getApprovalMap(): Map<string, PendingApprovalEntry> {
  if (!global._pendingToolApprovals) {
    global._pendingToolApprovals = new Map<string, PendingApprovalEntry>();
  }
  return global._pendingToolApprovals;
}

function getChannelHandlers(): Map<string, (decision: BrokerApprovalDecision) => void> {
  if (!global._approvalChannelHandlers) {
    global._approvalChannelHandlers = new Map<string, (decision: BrokerApprovalDecision) => void>();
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
      const parsed = JSON.parse(message) as Partial<BrokerApprovalDecision>;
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

export function createPendingApproval(params: {
  userId: string;
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
}): { approvalId: string; promise: Promise<BrokerApprovalDecision> } {
  const map = getApprovalMap();
  const approvalId = `apr_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const callerUserId = (params.userId || 'default').trim() || 'default';
  const timeoutMs = params.timeoutMs ?? 120_000;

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
  const promise = new Promise<BrokerApprovalDecision>((resolve) => {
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

    const finish = (decision: BrokerApprovalDecision) => {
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

export function getPendingApprovalsForUser(userId: string): Array<{
  approval_id: string;
  session_id: string;
  tool: string;
  input: Record<string, unknown>;
  created_at: number;
}> {
  const caller = (userId || 'default').trim() || 'default';
  const out: Array<{
    approval_id: string;
    session_id: string;
    tool: string;
    input: Record<string, unknown>;
    created_at: number;
  }> = [];

  for (const entry of getApprovalMap().values()) {
    if (entry.userId === caller) {
      out.push({
        approval_id: entry.id,
        session_id: entry.sessionId,
        tool: entry.tool,
        input: entry.input,
        created_at: entry.createdAt,
      });
    }
  }
  return out;
}

export function clearPendingApprovals(): void {
  const map = getApprovalMap();
  for (const entry of map.values()) {
    clearTimeout(entry.timer);
  }
  map.clear();
  getChannelHandlers().clear();
}
