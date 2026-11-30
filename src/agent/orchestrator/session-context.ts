import type { AgentRuntimePorts } from '../ports';
import {
  DEFAULT_TITLES,
  type AgentEvent,
  type AgentUsageSummary,
  type ChatStreamPayload,
} from '../types';
import type { BlockAccumulator } from './block-accumulator';

export interface TurnSessionContext {
  history: Array<{ role: string; content: string }>;
  sessionMemory: string[];
  sessionModel?: string;
}

export async function* loadTurnSessionContext(params: {
  payload: ChatStreamPayload;
  effUserId: string;
  effModelFallback: string;
  accumulator: BlockAccumulator;
  ports: Pick<AgentRuntimePorts, 'sessions' | 'config' | 'logger'>;
}): AsyncGenerator<AgentEvent, TurnSessionContext, unknown> {
  const { payload, effUserId, effModelFallback, accumulator, ports } = params;
  const { sessions, config, logger } = ports;
  const sessionId = payload.session_id;

  const incoming = Array.isArray(payload.messages) ? payload.messages : [];
  let history = incoming.slice(-config.maxContextMessages);

  let sessionMemory: string[] = [];
  let sessionModel: string | undefined;
  let sessionExistsInDb = false;

  if (sessionId) {
    const sessionRec = await sessions.getSession(sessionId);
    if (sessionRec) {
      const ownerId = String(sessionRec.user_id || 'default').trim() || 'default';
      const canonicalOwner =
        typeof sessionRec.owner_id === 'string' ? sessionRec.owner_id.trim() : '';
      if (ownerId !== effUserId && canonicalOwner !== effUserId) {
        throw new Error('Forbidden: session belongs to another user');
      }
      sessionExistsInDb = true;
      if (sessionRec.memory) {
        sessionMemory = [...sessionRec.memory];
      }
      if (sessionRec.todos) {
        accumulator.collectedTodos = [...sessionRec.todos];
      }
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
  const shouldPersistSessionModel = Boolean(sessionId && (payload.model?.trim() || !sessionModel));

  let persistedTurn = false;
  if (sessionId && incoming.length > 0 && incoming[incoming.length - 1].role === 'user') {
    try {
      const userText = incoming[incoming.length - 1].content;
      const session = await sessions.ensureSession(
        sessionId,
        'New chat',
        effUserId,
        shouldPersistSessionModel ? { model: effModel } : undefined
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
          yield {
            step: 'session_meta',
            session_id: sessionId,
            title: cleanTitle,
          };
        }
      }
    } catch (err) {
      logger?.warn('Failed to persist user message', { sessionId, err });
    }
  }

  if (!persistedTurn && sessionId && sessionExistsInDb && shouldPersistSessionModel) {
    await sessions
      .updateSession(sessionId, {
        model: effModel,
      })
      .catch((err) => logger?.warn('Failed to persist session model', { sessionId, err }));
  }

  return {
    history,
    sessionMemory,
    sessionModel: effModel,
  };
}

export async function persistAssistantTurn(params: {
  sessionId?: string;
  depth: number;
  effUserId: string;
  accumulator: BlockAccumulator;
  finalUsage?: AgentUsageSummary;
  ports: Pick<AgentRuntimePorts, 'sessions' | 'logger'>;
}): Promise<void> {
  const { sessionId, depth, effUserId, accumulator, finalUsage, ports } = params;
  if (
    !sessionId ||
    depth !== 0 ||
    (accumulator.collectedAnswer.length === 0 &&
      accumulator.collectedTraces.length === 0 &&
      accumulator.collectedTodos.length === 0)
  ) {
    return;
  }

  const { sessions, logger } = ports;
  try {
    accumulator.markRunningStepsDone();
    const fullAnswer = accumulator.getFullAnswer();
    await sessions.addMessage({
      session_id: sessionId,
      user_id: effUserId,
      role: 'assistant',
      content: fullAnswer || '(Completed tool execution)',
      thoughts: accumulator.collectedThoughts,
      tool_traces: accumulator.collectedTraces,
      todos: accumulator.collectedTodos,
      blocks: accumulator.collectedBlocks,
      ...(accumulator.collectedArtifacts.length > 0
        ? { artifacts: accumulator.collectedArtifacts }
        : {}),
      usage: finalUsage,
    });
  } catch (err) {
    logger?.warn('Failed to persist assistant response', { sessionId, err });
  }
}
