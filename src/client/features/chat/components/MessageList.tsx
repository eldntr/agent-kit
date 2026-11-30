import React, { useMemo } from 'react';
import type { ChatAttachment, ChatMessage as ChatMessageType } from '../../../../shared';
import { findPrecedingUserPrompt } from '../hooks/useChatTurn';
import ChatMessage from './ChatMessage';

interface HistoricalMessageListProps {
  messages: ChatMessageType[];
  onRegeneratePrompt: (prompt: string, attachments?: ChatAttachment[]) => void;
}

export const HistoricalMessageList = React.memo(function HistoricalMessageList({
  messages,
  onRegeneratePrompt,
}: HistoricalMessageListProps) {
  return (
    <>
      {messages.map((msg, idx) => {
        const prompt =
          msg.role === 'assistant' ? findPrecedingUserPrompt(messages, idx) : undefined;
        return (
          <ChatMessage
            key={msg.id}
            message={msg}
            regeneratePrompt={prompt}
            onRegeneratePrompt={prompt ? onRegeneratePrompt : undefined}
          />
        );
      })}
    </>
  );
});

interface ActiveStreamTurnProps {
  message: ChatMessageType | null;
}

export const ActiveStreamTurn = React.memo(function ActiveStreamTurn({
  message,
}: ActiveStreamTurnProps) {
  if (!message) return null;
  return <ChatMessage message={message} />;
});

interface MessageListProps {
  messages: ChatMessageType[];
  isStreaming: boolean;
  onRegeneratePrompt: (prompt: string, attachments?: ChatAttachment[]) => void;
}

export default function MessageList({
  messages,
  isStreaming,
  onRegeneratePrompt,
}: MessageListProps) {
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const hasActiveStreamingTail = Boolean(
    isStreaming && lastMsg && lastMsg.role === 'assistant' && lastMsg.isStreaming
  );

  const historicalMessages = useMemo(
    () => (hasActiveStreamingTail ? messages.slice(0, -1) : messages),
    [messages, hasActiveStreamingTail]
  );

  return (
    <>
      <HistoricalMessageList
        messages={historicalMessages}
        onRegeneratePrompt={onRegeneratePrompt}
      />
      {hasActiveStreamingTail && <ActiveStreamTurn message={lastMsg} />}
    </>
  );
}
