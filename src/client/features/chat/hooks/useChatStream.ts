import { useState, useRef, useCallback, useEffect } from 'react';
import { chatApi } from '../../../api';
import type {
  ArtifactRef,
  ChatAttachment,
  ChatStreamEvent,
  MessageUsage,
  PendingToolApproval,
  TodoItem,
} from '../../../../shared';
import type { McpServerBase } from '../../../../shared';
import type { ApprovalMode } from '../../../../shared';

export interface StreamChatParams {
  historyForApi: Array<{ role: string; content: string }>;
  customMcps?: McpServerBase[];
  activeSkills?: string[];
  sessionId?: string;
  model?: string;
  fallbackModels?: string[];
  temperature?: number;
  systemPrompt?: string;
  customRules?: string;
  approvalMode?: ApprovalMode;
  attachments?: ChatAttachment[];
  onSessionMeta?: (meta: ChatStreamEvent) => void;
  onThought?: (content: string) => void;
  onAction?: (tool: string, input: unknown, id?: string) => void;
  onObservation?: (output: unknown, id?: string) => void;
  onTodo?: (todos: TodoItem[]) => void;
  onMemory?: (memory: string[]) => void;
  onArtifact?: (artifacts: ArtifactRef[]) => void;
  onStatus?: (message: string) => void;
  onApprovalRequired?: (approval: PendingToolApproval) => void;
  onApprovalResolved?: (approvalId: string, approved: boolean, note?: string) => void;
  onUsage?: (usage: MessageUsage) => void;
  onDelta?: (delta: string) => void;
  onError?: (error: string) => void;
  onFinish?: () => void;
}

export function useChatStream() {
  const [isLoading, setIsLoading] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const abortStream = useCallback((sessionId?: string | null) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (sessionId) {
      void chatApi.cancelSessionTurn(sessionId).catch(() => {});
    }
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const streamChat = useCallback(async (params: StreamChatParams) => {
    const {
      historyForApi,
      customMcps,
      activeSkills,
      sessionId,
      model,
      fallbackModels,
      temperature,
      systemPrompt,
      customRules,
      approvalMode,
      attachments,
      onSessionMeta,
      onThought,
      onAction,
      onObservation,
      onTodo,
      onMemory,
      onArtifact,
      onStatus,
      onApprovalRequired,
      onApprovalResolved,
      onUsage,
      onDelta,
      onError,
      onFinish,
    } = params;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);

    try {
      const response = await chatApi.openChatStream(
        {
          messages: historyForApi,
          custom_mcps: customMcps && customMcps.length > 0 ? customMcps : undefined,
          active_skills: activeSkills,
          session_id: sessionId,
          model: model || undefined,
          fallback_models: fallbackModels && fallbackModels.length > 0 ? fallbackModels : undefined,
          temperature: typeof temperature === 'number' ? temperature : undefined,
          system_prompt: systemPrompt || undefined,
          custom_rules: customRules || undefined,
          approval_mode: approvalMode,
          attachments: attachments && attachments.length > 0 ? attachments : undefined,
        },
        controller.signal
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      if (!response.body) {
        throw new Error('Response stream body is unavailable');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;

          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const event = JSON.parse(jsonStr) as ChatStreamEvent;

            if (event.step === 'session_meta' && onSessionMeta) {
              onSessionMeta(event);
            } else if (event.step === 'thought' && event.content && onThought) {
              onThought(event.content);
            } else if (event.step === 'action' && event.tool && onAction) {
              onAction(event.tool, event.input, event.id);
            } else if (event.step === 'observation' && onObservation) {
              onObservation(event.output, event.id);
            } else if (event.step === 'todo' && event.todos && onTodo) {
              onTodo(event.todos);
            } else if (event.step === 'memory' && event.memory && onMemory) {
              onMemory(event.memory);
            } else if (event.step === 'artifact' && Array.isArray(event.artifacts) && onArtifact) {
              onArtifact(event.artifacts);
            } else if (event.step === 'status' && onStatus) {
              onStatus(event.message || event.content || '');
            } else if (
              event.step === 'approval_required' &&
              event.approval_id &&
              event.tool &&
              onApprovalRequired
            ) {
              onApprovalRequired({
                approval_id: event.approval_id,
                tool: event.tool,
                input: event.input,
                status: 'pending',
              });
            } else if (
              event.step === 'approval_resolved' &&
              event.approval_id &&
              onApprovalResolved
            ) {
              onApprovalResolved(event.approval_id, Boolean(event.approved), event.note);
            } else if (event.step === 'usage' && event.usage && onUsage) {
              onUsage(event.usage);
            } else if (event.step === 'answer' && event.delta && onDelta) {
              onDelta(event.delta);
            } else if (event.step === 'error' && event.error && onError) {
              onError(event.error);
            }
          } catch (err) {
            console.warn('Failed to parse SSE chunk:', jsonStr, err);
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        const msg =
          err instanceof Error ? err.message : 'An error occurred while streaming the response.';
        onError?.(msg);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsLoading(false);
      onFinish?.();
    }
  }, []);

  return {
    isLoading,
    streamChat,
    abortStream,
  };
}
