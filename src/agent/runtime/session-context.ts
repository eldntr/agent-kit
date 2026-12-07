import type { TodoItem } from '../../shared';
import type { AgentRuntimePorts } from '../ports';
import {
  DEFAULT_TITLES,
  type AgentEvent,
  type AgentUsageSummary,
  type ChatStreamPayload,
} from '../types';
import type { AgentRunTracker } from './middleware';

export interface TurnSessionContext {
  history: Array<{ role: string; content: string }>;
  sessionMemory: string[];
  sessionTodos: TodoItem[];
  sessionModel?: string;
}

function assertSessionOwnership(
  sessionRec: { user_id?: unknown; owner_id?: unknown },
  effUserId: string
): void {
  const ownerId = String(sessionRec.user_id || 'default').trim() || 'default';
  const canonicalOwner = typeof sessionRec.owner_id === 'string' ? sessionRec.owner_id.trim() : '';
  if (ownerId !== effUserId && canonicalOwner !== effUserId) {
    throw new Error('Forbidden: session belongs to another user');
  }
}

export async function* loadTurnSessionContext(params: {
  payload: ChatStreamPayload;
  effUserId: string;
  effModelFallback: string;
  ports: Pick<AgentRuntimePorts, 'sessions' | 'config' | 'logger'>;
}): AsyncGenerator<AgentEvent, TurnSessionContext, unknown> {
  const { payload, effUserId, effModelFallback, ports } = params;
  const { sessions, config, logger } = ports;
  const sessionId = payload.session_id;

  const incoming = Array.isArray(payload.messages) ? payload.messages : [];
  let history = incoming.slice(-config.maxContextMessages);
  let sessionMemory: string[] = [];
  let sessionTodos: TodoItem[] = [];
  let sessionModel: string | undefined;
  let sessionExistsInDb = false;

  if (sessionId) {
    const sessionRec = await sessions.getSession(sessionId);
    if (sessionRec) {
      assertSessionOwnership(sessionRec, effUserId);
      sessionExistsInDb = true;
      if (sessionRec.memory) sessionMemory = [...sessionRec.memory];
      if (sessionRec.todos) sessionTodos = [...sessionRec.todos];
      if (typeof sessionRec.model === 'string' && sessionRec.model.trim()) {
        sessionModel = sessionRec.model.trim();
      }
    }
  }

  if (sessionId && incoming.length <= 1) {
    const stored = await sessions.getMessages(sessionId);
    if (stored.length > 0) {
      const prior = stored
        .filter((m) => m.content)
        .map((m) => ({ role: m.role, content: m.content }));
      history = [...prior, ...incoming].slice(-config.maxContextMessages * 2);
    }
  }

  const effModel = payload.model?.trim() || sessionModel?.trim() || effModelFallback;
  const shouldPersistModel = Boolean(sessionId && (payload.model?.trim() || !sessionModel));

  let persistedTurn = false;
  if (sessionId && incoming.length > 0 && incoming[incoming.length - 1].role === 'user') {
    try {
      const userText = incoming[incoming.length - 1].content;
      const session = await sessions.ensureSession(
        sessionId,
        'New chat',
        effUserId,
        shouldPersistModel ? { model: effModel } : undefined
      );
      persistedTurn = true;
      await sessions.addMessage({
        session_id: sessionId,
        user_id: effUserId,
        role: 'user',
        content: userText,
      });

      if (DEFAULT_TITLES.has(session.title)) {
        const cleanTitle = userText.trim().replace(/\n/g, ' ').slice(0, 40);
        if (cleanTitle) {
          await sessions.updateSessionTitle(sessionId, cleanTitle);
          yield { step: 'session_meta', session_id: sessionId, title: cleanTitle };
        }
      }
    } catch (err) {
      logger?.warn('Failed to persist user message', { sessionId, err });
    }
  }

  if (!persistedTurn && sessionId && sessionExistsInDb && shouldPersistModel) {
    await sessions
      .updateSession(sessionId, { model: effModel })
      .catch((err) => logger?.warn('Failed to persist session model', { sessionId, err }));
  }

  return { history, sessionMemory, sessionTodos, sessionModel: effModel };
}

/**
 * Validates session ownership and loads saved todos & model for an HITL `resume` turn.
 */
export async function loadResumeSessionContext(params: {
  sessionId?: string;
  effUserId: string;
  effModelFallback: string;
  ports: Pick<AgentRuntimePorts, 'sessions'>;
}): Promise<{ sessionTodos: TodoItem[]; effModel: string }> {
  const { sessionId, effUserId, effModelFallback, ports } = params;
  let sessionTodos: TodoItem[] = [];
  let effModel = effModelFallback;

  if (!sessionId) return { sessionTodos, effModel };

  const rec = await ports.sessions.getSession(sessionId).catch(() => null);
  if (rec) {
    assertSessionOwnership(rec, effUserId);
    if (rec.todos) sessionTodos = [...rec.todos];
    if (typeof rec.model === 'string' && rec.model.trim()) {
      effModel = rec.model.trim();
    }
  }

  return { sessionTodos, effModel };
}

export async function persistAssistantTurn(params: {
  sessionId?: string;
  depth: number;
  effUserId: string;
  tracker: AgentRunTracker;
  finalUsage?: AgentUsageSummary;
  ports: Pick<AgentRuntimePorts, 'sessions' | 'logger'>;
}): Promise<void> {
  const { sessionId, depth, effUserId, tracker, finalUsage, ports } = params;
  const fullAnswer = tracker.answers.join('').trim();
  if (
    !sessionId ||
    depth !== 0 ||
    (!fullAnswer && tracker.traces.length === 0 && tracker.todos.length === 0)
  ) {
    return;
  }

  try {
    await ports.sessions.addMessage({
      session_id: sessionId,
      user_id: effUserId,
      role: 'assistant',
      content: fullAnswer || '(Completed tool execution)',
      thoughts: tracker.thoughts,
      tool_traces: tracker.traces.map((t) => ({ ...t, status: 'done' })),
      todos: tracker.todos,
      ...(tracker.artifacts.length > 0 ? { artifacts: tracker.artifacts } : {}),
      usage: finalUsage,
    });
  } catch (err) {
    ports.logger?.warn('Failed to persist assistant response', { sessionId, err });
  }
}
