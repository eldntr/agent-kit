import { useReducer, useEffect, useCallback, useRef } from 'react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import { chatApi } from '../../../api';
import { buildStorageKey } from '../../../../shared';
import { mapBackendMessages } from './stream-reducer';
import type {
  BackendRawMessage,
  BackendSessionSummary,
  ChatMessage,
  ChatSession,
} from '../../../../shared';

interface SessionsState {
  sessions: ChatSession[];
  activeSessionId: string | null;
}

type SessionsAction =
  | { type: 'SET_ACTIVE_ID'; sessionId: string | null }
  | {
      type: 'MERGE_DB_SESSIONS';
      dbSessions: ChatSession[];
      preferredActiveId: string | null;
    }
  | {
      type: 'SET_SESSION_DETAILS';
      sessionId: string;
      session?: BackendSessionSummary;
      messages: ChatMessage[];
    }
  | { type: 'ADD_CREATED_SESSION'; session: ChatSession }
  | { type: 'DELETE_SESSION'; sessionId: string }
  | {
      type: 'UPDATE_SESSION_MESSAGES';
      sessionId: string;
      messages: ChatMessage[];
      title?: string;
    }
  | {
      type: 'UPDATE_SESSION_MODEL';
      sessionId: string;
      model: string;
    }
  | { type: 'APPLY_SESSIONS_TRANSFORM'; transform: (prev: ChatSession[]) => ChatSession[] };

function sessionsReducer(state: SessionsState, action: SessionsAction): SessionsState {
  switch (action.type) {
    case 'SET_ACTIVE_ID':
      return { ...state, activeSessionId: action.sessionId };

    case 'MERGE_DB_SESSIONS': {
      const prevMap = new Map(state.sessions.map((p) => [p.id, p]));
      const merged = action.dbSessions.map((dbs) => {
        const existing = prevMap.get(dbs.id);
        if (existing && existing.messages && existing.messages.length > 0) {
          return { ...dbs, messages: existing.messages, loaded: true };
        }
        return dbs;
      });
      return {
        sessions: merged,
        activeSessionId: action.preferredActiveId,
      };
    }

    case 'SET_SESSION_DETAILS':
      return {
        ...state,
        sessions: state.sessions.map((s) => {
          if (s.id !== action.sessionId) return s;
          if (s.messages.some((m) => m.isStreaming)) {
            return s;
          }
          return {
            ...s,
            title: action.session?.title || s.title,
            memory: action.session?.memory || s.memory,
            todos: action.session?.todos || s.todos,
            model: action.session?.model || s.model,
            messages: action.messages,
            loaded: true,
          };
        }),
      };

    case 'ADD_CREATED_SESSION':
      return {
        sessions: [
          action.session,
          ...state.sessions.filter((s) => s.id !== action.session.id),
        ],
        activeSessionId: action.session.id,
      };

    case 'DELETE_SESSION': {
      const remaining = state.sessions.filter((s) => s.id !== action.sessionId);
      const nextActiveId =
        state.activeSessionId === action.sessionId
          ? remaining[0]?.id ?? null
          : state.activeSessionId;
      return {
        sessions: remaining,
        activeSessionId: nextActiveId,
      };
    }

    case 'UPDATE_SESSION_MESSAGES':
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.sessionId
            ? {
                ...s,
                title: action.title || s.title,
                messages: action.messages,
                loaded: true,
              }
            : s
        ),
      };

    case 'UPDATE_SESSION_MODEL':
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.sessionId ? { ...s, model: action.model } : s
        ),
      };

    case 'APPLY_SESSIONS_TRANSFORM':
      return {
        ...state,
        sessions: action.transform(state.sessions),
      };
  }
}

export function useSessions(activeUserId = 'default') {
  const { storagePrefix } = useAppBranding();
  const activeSessionStorageKey = buildStorageKey(
    storagePrefix,
    'active_session_id'
  );

  const [state, dispatch] = useReducer(sessionsReducer, {
    sessions: [],
    activeSessionId: null,
  });

  const activeSessionIdRef = useRef<string | null>(null);
  const sessionsRef = useRef<ChatSession[]>([]);
  sessionsRef.current = state.sessions;

  // Hydrate saved session ID on client only (SSR-safe)
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(activeSessionStorageKey);
      if (stored) {
        activeSessionIdRef.current = stored;
        dispatch({ type: 'SET_ACTIVE_ID', sessionId: stored });
      }
    } catch {
      // ignore storage errors
    }
  }, [activeSessionStorageKey]);

  // Persist activeSessionId cleanly after state changes
  useEffect(() => {
    activeSessionIdRef.current = state.activeSessionId;
    try {
      if (state.activeSessionId) {
        window.localStorage.setItem(activeSessionStorageKey, state.activeSessionId);
      } else {
        window.localStorage.removeItem(activeSessionStorageKey);
      }
    } catch (err) {
      console.warn('Failed to save activeSessionId:', err);
    }
  }, [activeSessionStorageKey, state.activeSessionId]);

  const loadSessionMessages = useCallback(
    async (sessionId: string, signal?: AbortSignal) => {
      if (!sessionId) return;
      try {
        const data = await chatApi.getSessionDetails(sessionId, signal);
        const mappedMessages = mapBackendMessages(
          (data.messages || []) as BackendRawMessage[]
        );
        dispatch({
          type: 'SET_SESSION_DETAILS',
          sessionId,
          session: data.session,
          messages: mappedMessages,
        });
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Failed to load session history from backend:', err);
        }
      }
    },
    []
  );

  const fetchDbSessions = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const data = await chatApi.listSessions(signal);
        const dbSessions: ChatSession[] = (data.sessions || []).map((s) => ({
          id: s.id,
          userId: s.user_id || activeUserId,
          title: s.title,
          memory: s.memory || [],
          todos: s.todos || [],
          createdAt: s.created_at,
          automation_slug: s.automation_slug,
          automation_id: s.automation_id,
          automation_name: s.automation_name,
          decision: s.decision,
          model: s.model,
          messages: [],
          loaded: false,
        }));

        const currentActiveId = activeSessionIdRef.current;
        const hasCurrent = Boolean(
          currentActiveId && dbSessions.some((s) => s.id === currentActiveId)
        );
        const preferredActiveId = hasCurrent
          ? currentActiveId
          : dbSessions[0]?.id ?? null;

        dispatch({
          type: 'MERGE_DB_SESSIONS',
          dbSessions,
          preferredActiveId,
        });

        if (preferredActiveId) {
          await loadSessionMessages(preferredActiveId, signal);
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Failed to load sessions from backend:', err);
        }
      }
    },
    [activeUserId, loadSessionMessages]
  );

  const handleNewSession = useCallback(
    async (initialTitle = 'New chat', initialModel?: string): Promise<ChatSession> => {
      const rawTitle = typeof initialTitle === 'string' ? initialTitle : 'New chat';
      const cleanTitle = rawTitle.slice(0, 40).trim() || 'New chat';
      const cleanModel =
        typeof initialModel === 'string' && initialModel.trim()
          ? initialModel.trim()
          : undefined;
      let sessionRecord: ChatSession;

      try {
        const created = await chatApi.createSession({
          title: cleanTitle,
          ...(cleanModel ? { model: cleanModel } : {}),
        });
        sessionRecord = {
          id: created.id,
          userId: created.user_id || activeUserId,
          title: created.title || cleanTitle,
          memory: created.memory || [],
          todos: created.todos || [],
          createdAt: created.created_at || new Date().toISOString(),
          model: created.model || cleanModel,
          messages: [],
          loaded: true,
        };
      } catch (err) {
        console.warn('Backend unreachable, using fallback session ID:', err);
        sessionRecord = {
          id: `session-${Date.now()}`,
          userId: activeUserId,
          title: cleanTitle,
          memory: [],
          todos: [],
          createdAt: new Date().toISOString(),
          model: cleanModel,
          messages: [],
          loaded: true,
        };
      }

      dispatch({ type: 'ADD_CREATED_SESSION', session: sessionRecord });
      return sessionRecord;
    },
    [activeUserId]
  );

  const handleSelectSession = useCallback(
    async (id: string) => {
      dispatch({ type: 'SET_ACTIVE_ID', sessionId: id });
      const target = sessionsRef.current.find((s) => s.id === id);
      if (target && (!target.loaded || target.messages.length === 0)) {
        await loadSessionMessages(id);
      }
    },
    [loadSessionMessages]
  );

  const handleDeleteSession = useCallback(async (id: string) => {
    dispatch({ type: 'DELETE_SESSION', sessionId: id });
    try {
      await chatApi.deleteSession(id);
    } catch (err) {
      console.warn('Failed to delete session from backend:', err);
    }
  }, []);

  const updateSessionMessages = useCallback(
    (sessionId: string, messages: ChatMessage[], title?: string) => {
      dispatch({ type: 'UPDATE_SESSION_MESSAGES', sessionId, messages, title });
    },
    []
  );

  const handleUpdateSessionModel = useCallback(
    async (sessionId: string, model: string) => {
      const cleanModel = model.trim();
      if (!sessionId || !cleanModel) return;
      dispatch({ type: 'UPDATE_SESSION_MODEL', sessionId, model: cleanModel });
      try {
        await chatApi.updateSession(sessionId, { model: cleanModel });
      } catch (err) {
        console.warn('Failed to persist session model:', err);
      }
    },
    []
  );

  const transformSessions = useCallback(
    (transform: (prev: ChatSession[]) => ChatSession[]) => {
      dispatch({ type: 'APPLY_SESSIONS_TRANSFORM', transform });
    },
    []
  );

  const activeSession =
    state.sessions.find((s) => s.id === state.activeSessionId) || null;
  const messages = activeSession?.messages || [];

  return {
    sessions: state.sessions,
    activeSessionId: state.activeSessionId,
    activeSession,
    messages,
    fetchDbSessions,
    handleNewSession,
    handleSelectSession,
    handleDeleteSession,
    handleUpdateSessionModel,
    updateSessionMessages,
    transformSessions,
  };
}
