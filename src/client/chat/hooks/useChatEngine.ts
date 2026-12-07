import type { AIMessage, Interrupt, Message, ToolCallWithResult } from '@langchain/langgraph-sdk';
import { FetchStreamTransport, useStream } from '@langchain/langgraph-sdk/react';
import { getToolCallsWithResults } from '@langchain/langgraph-sdk/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ArtifactRef,
  ChatAttachment,
  ChatSession,
  CustomMcpServer,
  MessageUsage,
  PendingToolApproval,
  TodoItem,
  UserSettings,
} from '../../../shared';
import { chatApi, getActiveUserId } from '../../api';
import {
  type ActiveTurnMeta,
  extractMessageText,
  findPrecedingUserPrompt,
  toLangGraphInitialValues,
} from '../message-helpers';

export {
  type ActiveTurnMeta,
  extractMessageText,
  findPrecedingUserPrompt,
  toLangGraphInitialValues,
} from '../message-helpers';

const EMPTY_META: ActiveTurnMeta = { todos: [], artifacts: [] };

export function useChatEngine(params: {
  sessions: ChatSession[];
  activeSession: ChatSession | null;
  activeSessionId: string | null;
  handleNewSession: (initialTitle?: string, initialModel?: string) => Promise<ChatSession>;
  loadSessionMessages: (sessionId: string) => Promise<void>;
  transformSessions: React.Dispatch<React.SetStateAction<ChatSession[]>>;
  customMcps: CustomMcpServer[];
  activeMcpNames: string[];
  activeSkillNames: string[];
  activeModel: string;
  userSettings: UserSettings;
}) {
  const {
    sessions,
    activeSession,
    activeSessionId,
    handleNewSession,
    loadSessionMessages,
    transformSessions,
    customMcps,
    activeMcpNames,
    activeSkillNames,
    activeModel,
    userSettings,
  } = params;

  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeTurnSessionRef = useRef<string | null>(null);
  const isStartingRef = useRef(false);
  const lastSubmittedRef = useRef<{ promptText: string; attachments?: ChatAttachment[] } | null>(
    null
  );
  const hasTurnErroredRef = useRef(false);

  const [boundThreadId, setBoundThreadId] = useState<string | null>(activeSessionId);
  const [turnMeta, setTurnMeta] = useState<ActiveTurnMeta>(EMPTY_META);
  const [attachmentsByMsgId, setAttachmentsByMsgId] = useState<Record<string, ChatAttachment[]>>(
    {}
  );
  const [streamError, setStreamError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  const initialValues = useMemo(
    () =>
      toLangGraphInitialValues(
        activeSession?.messages || [],
        activeSession?.pendingApprovals || []
      ),
    [activeSession?.messages, activeSession?.pendingApprovals]
  );

  const transport = useMemo(
    () =>
      new FetchStreamTransport({
        apiUrl: '/api/v1/chat/stream',
        onRequest: (_url, init) => ({
          ...init,
          credentials: 'include',
          headers: { ...(init.headers || {}), 'X-User-ID': getActiveUserId() },
        }),
        fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
          const response = await fetch(url, init);
          if (!response.ok) {
            let msg = `HTTP ${response.status}: ${response.statusText}`;
            try {
              const data = (await response.json()) as { error?: unknown; detail?: unknown };
              if (typeof data.error === 'string' && data.error.trim()) msg = data.error.trim();
              else if (typeof data.detail === 'string' && data.detail.trim())
                msg = data.detail.trim();
            } catch {
              // ignore non-JSON error bodies
            }
            throw new Error(msg);
          }
          return response;
        },
      }),
    []
  );

  const stream = useStream({
    transport,
    threadId: boundThreadId ?? undefined,
    initialValues,
    onCustomEvent: (data) => {
      if (!data || typeof data !== 'object' || !('step' in data)) return;
      const ev = data as Record<string, any>;
      const targetSid = activeTurnSessionRef.current || activeSessionId;
      if (ev.step === 'session_meta' && ev.title && targetSid) {
        transformSessions((prev) =>
          prev.map((s) => (s.id === targetSid ? { ...s, title: String(ev.title) } : s))
        );
      } else if (ev.step === 'memory' && Array.isArray(ev.memory) && targetSid) {
        transformSessions((prev) =>
          prev.map((s) => (s.id === targetSid ? { ...s, memory: ev.memory } : s))
        );
      } else if (ev.step === 'todo' && Array.isArray(ev.todos)) {
        setTurnMeta((p) => ({ ...p, todos: ev.todos }));
      } else if (ev.step === 'artifact' && Array.isArray(ev.artifacts)) {
        setTurnMeta((p) => {
          const seen = new Set(p.artifacts.map((a) => `${a.kind}:${a.url}`));
          const merged = [...p.artifacts];
          for (const a of ev.artifacts as ArtifactRef[]) {
            const k = `${a.kind}:${a.url}`;
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(a);
            }
          }
          return { ...p, artifacts: merged };
        });
      } else if (ev.step === 'usage' && ev.usage) {
        setTurnMeta((p) => ({ ...p, usage: ev.usage as MessageUsage }));
      } else if (ev.step === 'status') {
        setTurnMeta((p) => ({ ...p, statusText: ev.message || ev.content || undefined }));
      } else if (ev.step === 'approval_required') {
        setTurnMeta((p) => ({ ...p, statusText: 'Waiting for tool approval...' }));
      }
    },
    onError: (err) => {
      hasTurnErroredRef.current = true;
      setStreamError(err instanceof Error ? err.message : String(err || 'Stream failed'));
      setTurnMeta((p) => ({ ...p, statusText: undefined }));
      setCanRetry(Boolean(lastSubmittedRef.current));
      isStartingRef.current = false;
    },
    onFinish: (state) => {
      isStartingRef.current = false;
      if (!hasTurnErroredRef.current) {
        setCanRetry(false);
        lastSubmittedRef.current = null;
      }
      const hasInterrupt = Array.isArray((state.values as any)?.__interrupt__)
        ? (state.values as any).__interrupt__.length > 0
        : false;
      setTurnMeta((p) => ({
        ...p,
        statusText: hasInterrupt ? 'Waiting for tool approval...' : undefined,
      }));
      const targetSid = activeTurnSessionRef.current;
      activeTurnSessionRef.current = null;
      if (targetSid && !hasInterrupt) {
        void loadSessionMessages(targetSid);
      }
    },
  });

  useEffect(() => {
    if (!isStartingRef.current && !stream.isLoading && activeSessionId !== boundThreadId) {
      setBoundThreadId(activeSessionId);
      setTurnMeta(EMPTY_META);
      setStreamError(null);
      setCanRetry(false);
      lastSubmittedRef.current = null;
    }
  }, [activeSessionId, boundThreadId, stream.isLoading]);

  const messages: Message[] =
    stream.isLoading || stream.values?.messages ? stream.messages : initialValues.messages;
  const interrupts: Interrupt<PendingToolApproval>[] =
    stream.isLoading || stream.values?.__interrupt__
      ? (stream.interrupts as Interrupt<PendingToolApproval>[])
      : initialValues.__interrupt__;

  const toolCallsByAiId = useMemo(() => {
    const map = new Map<string, ToolCallWithResult[]>();
    for (const tc of getToolCallsWithResults(messages)) {
      const id = tc.aiMessage.id || '';
      const list = map.get(id) || [];
      list.push(tc);
      map.set(id, list);
    }
    return map;
  }, [messages]);

  const getToolCallsForMessage = useCallback(
    (msg: AIMessage) => toolCallsByAiId.get(msg.id || '') || [],
    [toolCallsByAiId]
  );

  const handleSend = useCallback(
    async (promptText?: string, attachments?: ChatAttachment[]): Promise<boolean> => {
      const validAttachments = attachments?.length ? attachments : undefined;
      const textToSend =
        (promptText || '').trim() ||
        (validAttachments ? 'Please inspect the attached file(s).' : '');
      if (!textToSend || stream.isLoading || interrupts.length > 0) return false;

      hasTurnErroredRef.current = false;
      lastSubmittedRef.current = { promptText: textToSend, attachments: validAttachments };
      isStartingRef.current = true;
      setStreamError(null);
      setCanRetry(false);
      setTurnMeta(EMPTY_META);

      try {
        let target = sessionsRef.current.find((s) => s.id === activeSessionId);
        if (!target) {
          target = await handleNewSession(textToSend, activeModel.trim() || userSettings.model);
        }

        const currentId = target.id;
        activeTurnSessionRef.current = currentId;

        if (target.messages.length === 0) {
          const cleanTitle = textToSend.slice(0, 40).trim() || 'New chat';
          transformSessions((prev) =>
            prev.map((s) => (s.id === currentId ? { ...s, title: cleanTitle } : s))
          );
        }

        const humanMsgId = `human_${Date.now()}`;
        if (validAttachments) {
          setAttachmentsByMsgId((p) => ({ ...p, [humanMsgId]: validAttachments }));
        }

        const optimisticHuman: Message = { id: humanMsgId, type: 'human', content: textToSend };
        const baseMsgs = messages.length > 0 ? messages : initialValues.messages;
        const activeCustomMcps = customMcps.filter((m) => activeMcpNames.includes(m.name));

        await stream.submit(
          {
            messages: [optimisticHuman],
            session_id: currentId,
            active_skills: activeSkillNames,
            model: activeModel.trim() || target.model || userSettings.model || undefined,
            fallback_models: userSettings.fallback_models?.length
              ? userSettings.fallback_models
              : undefined,
            temperature:
              typeof userSettings.temperature === 'number' ? userSettings.temperature : undefined,
            system_prompt: userSettings.system_prompt || undefined,
            custom_rules: userSettings.custom_rules || undefined,
            approval_mode: userSettings.approval_mode,
            ...(activeCustomMcps.length ? { custom_mcps: activeCustomMcps } : {}),
            ...(validAttachments ? { attachments: validAttachments } : {}),
          },
          {
            config: { configurable: { thread_id: currentId } },
            optimisticValues: {
              messages: [...baseMsgs, optimisticHuman],
              __interrupt__: [],
            },
          }
        );
        return true;
      } catch (err) {
        hasTurnErroredRef.current = true;
        setStreamError(
          err instanceof Error ? err.message : String(err || 'Failed to send message')
        );
        isStartingRef.current = false;
        setCanRetry(true);
        return false;
      }
    },
    [
      stream,
      interrupts.length,
      activeSessionId,
      handleNewSession,
      activeModel,
      userSettings,
      transformSessions,
      messages,
      initialValues.messages,
      customMcps,
      activeMcpNames,
      activeSkillNames,
    ]
  );

  const handleRetry = useCallback(async () => {
    const last = lastSubmittedRef.current;
    if (!last || stream.isLoading) return;
    await handleSend(last.promptText, last.attachments);
  }, [handleSend, stream.isLoading]);

  const handleResolveApproval = useCallback(
    async (approvalId: string, approved: boolean, note?: string, tool?: string) => {
      if (!activeSessionId || stream.isLoading) return;
      isStartingRef.current = true;
      setStreamError(null);
      setTurnMeta((p) => ({ ...p, statusText: 'Resuming after approval...' }));
      activeTurnSessionRef.current = activeSessionId;
      const cleanNote = note?.trim();

      await stream.submit(null, {
        command: {
          resume: {
            approval_id: approvalId,
            ...(tool ? { tool } : {}),
            approved,
            ...(cleanNote ? { note: cleanNote } : {}),
          },
        },
        config: { configurable: { thread_id: activeSessionId } },
        optimisticValues: {
          messages,
          __interrupt__: [],
        },
      });
    },
    [activeSessionId, stream, messages]
  );

  const abortStream = useCallback(
    (sessionId?: string | null) => {
      isStartingRef.current = false;
      void stream.stop();
      setTurnMeta((p) => ({ ...p, statusText: undefined }));
      if (sessionId) void chatApi.cancelSessionTurn(sessionId).catch(() => {});
    },
    [stream]
  );

  return {
    messages,
    interrupts,
    getToolCallsForMessage,
    turnMeta,
    attachmentsByMsgId,
    streamError,
    canRetry,
    isLoading: stream.isLoading,
    hasPendingApproval: interrupts.length > 0,
    handleSend,
    handleRetry,
    handleResolveApproval,
    abortStream,
  };
}
