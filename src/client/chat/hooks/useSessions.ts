import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildStorageKey,
  type BackendRawMessage,
  type ChatSession,
  type PendingToolApproval,
} from '../../../shared';
import { chatApi } from '../../api';
import { useAppBranding } from '../../shell/AppBrandingContext';

function syncThreadUrl(sessionId: string | null, mode: 'push' | 'replace' = 'replace'): void {
  if (typeof window === 'undefined') return;
  const targetPath = sessionId ? `/chat/${encodeURIComponent(sessionId)}` : '/';
  if (window.location.pathname === targetPath) return;
  try {
    if (mode === 'push') {
      window.history.pushState({ threadId: sessionId }, '', targetPath);
    } else {
      window.history.replaceState({ threadId: sessionId }, '', targetPath);
    }
  } catch {
    // ignore history errors
  }
}

function parseThreadIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/chat\/([^/]+)\/?$/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function useSessions(activeUserId = 'default', initialThreadId?: string) {
  const { storagePrefix } = useAppBranding();
  const activeSessionKey = buildStorageKey(storagePrefix, 'active_session_id');
  const cleanInitialId = initialThreadId?.trim() || null;

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(cleanInitialId);
  const activeIdRef = useRef<string | null>(cleanInitialId);
  const sessionsRef = useRef<ChatSession[]>([]);
  sessionsRef.current = sessions;

  useEffect(() => {
    if (cleanInitialId) {
      activeIdRef.current = cleanInitialId;
      setActiveSessionId(cleanInitialId);
      return;
    }
    try {
      const stored = window.localStorage.getItem(activeSessionKey);
      if (stored) {
        activeIdRef.current = stored;
        setActiveSessionId(stored);
      }
    } catch {
      // ignore storage errors
    }
  }, [activeSessionKey, cleanInitialId]);

  useEffect(() => {
    activeIdRef.current = activeSessionId;
    try {
      if (activeSessionId) window.localStorage.setItem(activeSessionKey, activeSessionId);
      else window.localStorage.removeItem(activeSessionKey);
    } catch {
      // ignore storage errors
    }
  }, [activeSessionKey, activeSessionId]);

  const loadSessionMessages = useCallback(async (sessionId: string, signal?: AbortSignal) => {
    if (!sessionId) return;
    try {
      const data = await chatApi.getSessionDetails(sessionId, signal);
      setSessions((prev) =>
        prev.map((s) =>
          s.id !== sessionId
            ? s
            : {
                ...s,
                title: data.session?.title || s.title,
                memory: data.session?.memory || s.memory,
                todos: data.session?.todos || s.todos,
                model: data.session?.model || s.model,
                messages: (data.messages || []) as BackendRawMessage[],
                pendingApprovals: (data.pending_approvals || []) as PendingToolApproval[],
                loaded: true,
              }
        )
      );
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.warn('Failed to load session history from backend:', err);
      }
    }
  }, []);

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

        const currentId = activeIdRef.current;
        const preferredId =
          currentId && dbSessions.some((s) => s.id === currentId)
            ? currentId
            : (dbSessions[0]?.id ?? null);

        setSessions((prev) => {
          const prevMap = new Map(prev.map((p) => [p.id, p]));
          return dbSessions.map((dbs) => {
            const existing = prevMap.get(dbs.id);
            return existing?.messages?.length
              ? {
                  ...dbs,
                  messages: existing.messages,
                  pendingApprovals: existing.pendingApprovals,
                  loaded: true,
                }
              : dbs;
          });
        });
        setActiveSessionId(preferredId);
        syncThreadUrl(preferredId, 'replace');

        if (preferredId) await loadSessionMessages(preferredId, signal);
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
      const cleanTitle =
        (typeof initialTitle === 'string' ? initialTitle : 'New chat').slice(0, 40).trim() ||
        'New chat';
      const cleanModel = initialModel?.trim() || undefined;
      let record: ChatSession;
      try {
        const created = await chatApi.createSession({
          title: cleanTitle,
          ...(cleanModel ? { model: cleanModel } : {}),
        });
        record = {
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
      } catch {
        record = {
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
      setSessions((prev) => [record, ...prev.filter((s) => s.id !== record.id)]);
      setActiveSessionId(record.id);
      syncThreadUrl(record.id, 'replace');
      return record;
    },
    [activeUserId]
  );

  const handleSelectSession = useCallback(
    async (id: string) => {
      setActiveSessionId(id);
      syncThreadUrl(id, 'push');
      const target = sessionsRef.current.find((s) => s.id === id);
      if (target && (!target.loaded || target.messages.length === 0)) {
        await loadSessionMessages(id);
      }
    },
    [loadSessionMessages]
  );

  const handleDeleteSession = useCallback(async (id: string) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (activeIdRef.current === id) {
        const nextId = remaining[0]?.id ?? null;
        setActiveSessionId(nextId);
        syncThreadUrl(nextId, 'replace');
      }
      return remaining;
    });
    try {
      await chatApi.deleteSession(id);
    } catch (err) {
      console.warn('Failed to delete session from backend:', err);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const targetId = parseThreadIdFromPath(window.location.pathname);
      if (targetId === activeIdRef.current) return;
      setActiveSessionId(targetId);
      if (targetId) {
        const target = sessionsRef.current.find((s) => s.id === targetId);
        if (!target || !target.loaded || target.messages.length === 0) {
          void loadSessionMessages(targetId);
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [loadSessionMessages]);

  const handleUpdateSessionModel = useCallback(async (sessionId: string, model: string) => {
    const cleanModel = model.trim();
    if (!sessionId || !cleanModel) return;
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, model: cleanModel } : s)));
    try {
      await chatApi.updateSession(sessionId, { model: cleanModel });
    } catch (err) {
      console.warn('Failed to persist session model:', err);
    }
  }, []);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  return {
    sessions,
    activeSessionId,
    activeSession,
    loadSessionMessages,
    fetchDbSessions,
    handleNewSession,
    handleSelectSession,
    handleDeleteSession,
    handleUpdateSessionModel,
    transformSessions: setSessions,
  };
}
