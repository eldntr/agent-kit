import crypto from 'node:crypto';

interface ActiveChatTurnEntry {
  turnId: string;
  sessionId: string;
  userId: string;
  controller: AbortController;
  startedAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var _agentKitActiveChatTurns: Map<string, ActiveChatTurnEntry> | undefined;
}

function getRegistryMap(): Map<string, ActiveChatTurnEntry> {
  if (!global._agentKitActiveChatTurns) {
    global._agentKitActiveChatTurns = new Map<string, ActiveChatTurnEntry>();
  }
  return global._agentKitActiveChatTurns;
}

function makeTurnKey(sessionId: string, userId: string): string {
  return `${userId}:${sessionId}`;
}

/**
 * Registers a running interactive chat turn by `(sessionId, userId)` so explicit Stop clicks can
 * cancel it independently of transient browser SSE connection drops.
 */
export function registerActiveChatTurn(params: {
  sessionId?: string;
  userId: string;
  controller: AbortController;
}): { turnId: string; unregister: () => void } {
  const map = getRegistryMap();
  const turnId = `turn_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const sid = (params.sessionId || turnId).trim();
  const uid = (params.userId || 'default').trim() || 'default';
  const key = makeTurnKey(sid, uid);

  const entry: ActiveChatTurnEntry = {
    turnId,
    sessionId: sid,
    userId: uid,
    controller: params.controller,
    startedAt: Date.now(),
  };
  map.set(key, entry);

  return {
    turnId,
    unregister: () => {
      const current = map.get(key);
      if (current?.turnId === turnId) {
        map.delete(key);
      }
    },
  };
}

/**
 * Cancels an active turn owned by `userId` for `sessionId`.
 */
export function cancelActiveChatTurn(sessionId: string, userId: string): boolean {
  const sid = sessionId.trim();
  const uid = (userId || 'default').trim() || 'default';
  const map = getRegistryMap();
  const key = makeTurnKey(sid, uid);
  const entry = map.get(key);
  if (!entry) return false;

  entry.controller.abort();
  map.delete(key);
  return true;
}

export function getActiveChatTurnCount(): number {
  return getRegistryMap().size;
}
