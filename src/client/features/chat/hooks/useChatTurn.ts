import { useCallback } from 'react';
import type { ChatAttachment, ChatMessage, ChatSession } from '../../../../shared';
import type { CustomMcpServer } from '../../../../shared';
import type { UserSettings } from '../../../../shared';
import {
  applyAnswerDelta,
  applyApprovalRequired,
  applyApprovalResolved,
  applyMemoryUpdate,
  applySessionMeta,
  applyStatusUpdate,
  applyStreamError,
  applyStreamFinish,
  applyThoughtChunk,
  applyTodoUpdate,
  applyToolAction,
  applyToolObservation,
  applyUsageUpdate,
} from './stream-reducer';
import type { StreamChatParams } from './useChatStream';

export function findPrecedingUserPrompt(
  messages: ChatMessage[],
  assistantIndex: number
): string | undefined {
  for (let i = assistantIndex - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user' && messages[i].content.trim()) {
      return messages[i].content;
    }
  }
  return undefined;
}

interface UseChatTurnParams {
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  sessions: ChatSession[];
  activeSessionId: string | null;
  handleNewSession: (initialTitle?: string, initialModel?: string) => Promise<ChatSession>;
  updateSessionMessages: (
    sessionId: string,
    messages: ChatMessage[],
    title?: string
  ) => void;
  transformSessions: (transform: (prev: ChatSession[]) => ChatSession[]) => void;
  streamChat: (params: StreamChatParams) => Promise<void>;
  customMcps: CustomMcpServer[];
  activeMcpNames: string[];
  activeSkillNames: string[];
  activeModel: string;
  userSettings: UserSettings;
}

export function useChatTurn({
  input,
  setInput,
  isLoading,
  sessions,
  activeSessionId,
  handleNewSession,
  updateSessionMessages,
  transformSessions,
  streamChat,
  customMcps,
  activeMcpNames,
  activeSkillNames,
  activeModel,
  userSettings,
}: UseChatTurnParams) {
  return useCallback(
    async (customPrompt?: string, attachments?: ChatAttachment[]) => {
      const rawText = customPrompt || input;
      const validAttachments =
        Array.isArray(attachments) && attachments.length > 0
          ? attachments
          : undefined;
      const textToSend =
        rawText.trim() ||
        (validAttachments ? 'Please inspect the attached file(s).' : '');
      if (!textToSend || isLoading) return;

      if (!customPrompt) {
        setInput('');
      }

      const resolvedModel = activeModel.trim() || userSettings.model;
      let currentSession = sessions.find((s) => s.id === activeSessionId);
      if (!currentSession) {
        currentSession = await handleNewSession(textToSend, resolvedModel);
      }

      const currentId = currentSession.id;
      const nextTitle =
        currentSession.messages.length === 0
          ? textToSend.slice(0, 40).trim() || 'New chat'
          : currentSession.title;

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: textToSend,
        ...(validAttachments ? { attachments: validAttachments } : {}),
      };

      const assistantId = `assistant-${Date.now()}`;
      const initialAssistantMessage: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        thought: '',
        tools: [],
        todos: [],
        blocks: [],
        isStreaming: true,
      };

      const updatedMessages = [
        ...(currentSession.messages || []),
        userMessage,
        initialAssistantMessage,
      ];
      updateSessionMessages(currentId, updatedMessages, nextTitle);

      const activeCustomServers = customMcps.filter((m) =>
        activeMcpNames.includes(m.name)
      );

      await streamChat({
        historyForApi: [{ role: 'user', content: textToSend }],
        customMcps: activeCustomServers,
        activeSkills: activeSkillNames,
        sessionId: currentId,
        model: activeModel.trim() || currentSession.model || userSettings.model,
        fallbackModels: userSettings.fallback_models,
        temperature: userSettings.temperature,
        systemPrompt: userSettings.system_prompt,
        customRules: userSettings.custom_rules,
        approvalMode: userSettings.approval_mode,
        attachments: validAttachments,
        onSessionMeta: (meta) =>
          transformSessions((prev) =>
            applySessionMeta(prev, currentId, meta.title)
          ),
        onThought: (chunk) =>
          transformSessions((prev) =>
            applyThoughtChunk(prev, currentId, assistantId, chunk)
          ),
        onAction: (toolName, toolInput) =>
          transformSessions((prev) =>
            applyToolAction(prev, currentId, assistantId, toolName, toolInput)
          ),
        onObservation: (output) =>
          transformSessions((prev) =>
            applyToolObservation(prev, currentId, assistantId, output)
          ),
        onTodo: (todosList) =>
          transformSessions((prev) =>
            applyTodoUpdate(prev, currentId, assistantId, todosList)
          ),
        onMemory: (memoryList) =>
          transformSessions((prev) =>
            applyMemoryUpdate(prev, currentId, memoryList)
          ),
        onStatus: (statusText) =>
          transformSessions((prev) =>
            applyStatusUpdate(prev, currentId, assistantId, statusText)
          ),
        onApprovalRequired: (approval) =>
          transformSessions((prev) =>
            applyApprovalRequired(prev, currentId, assistantId, approval)
          ),
        onApprovalResolved: (approvalId, approved, note) =>
          transformSessions((prev) =>
            applyApprovalResolved(
              prev,
              currentId,
              assistantId,
              approvalId,
              approved,
              note
            )
          ),
        onUsage: (usage) =>
          transformSessions((prev) =>
            applyUsageUpdate(prev, currentId, assistantId, usage)
          ),
        onDelta: (deltaText) =>
          transformSessions((prev) =>
            applyAnswerDelta(prev, currentId, assistantId, deltaText)
          ),
        onError: (errorText) =>
          transformSessions((prev) =>
            applyStreamError(prev, currentId, assistantId, errorText)
          ),
        onFinish: () =>
          transformSessions((prev) =>
            applyStreamFinish(prev, currentId, assistantId)
          ),
      });
    },
    [
      input,
      setInput,
      isLoading,
      sessions,
      activeSessionId,
      handleNewSession,
      updateSessionMessages,
      transformSessions,
      streamChat,
      customMcps,
      activeMcpNames,
      activeSkillNames,
      activeModel,
      userSettings,
    ]
  );
}
