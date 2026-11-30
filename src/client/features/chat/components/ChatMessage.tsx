import React, { useCallback, useMemo } from 'react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import type { ChatAttachment, ChatMessage as ChatMessageType } from '../../../../shared';
import { AgentLogo } from '../../../ui';
import {
  buildChartPlacementPlan,
  extractChartsFromMessage,
  extractFilesFromMessage,
  normalizeMessageBlocks,
} from '../content-parser';
import MessageBlocksView from './MessageBlocksView';
import { ToolApprovalCard } from './ExecutionCards';
import {
  ChartDisplayCard,
  FileAttachmentList,
  MessageActionBar,
  ThinkingBox,
  UserMessageBubble,
} from './MessagePrimitives';
import styles from './chat.module.css';

interface ChatMessageProps {
  message: ChatMessageType;
  regeneratePrompt?: string;
  onRegeneratePrompt?: (prompt: string, attachments?: ChatAttachment[]) => void;
  onRegenerate?: () => void;
}

const ChatMessage = React.memo(function ChatMessage({
  message,
  regeneratePrompt,
  onRegeneratePrompt,
  onRegenerate,
}: ChatMessageProps) {
  const handleRegenerateClick = useCallback(() => {
    if (onRegenerate) {
      onRegenerate();
      return;
    }
    if (regeneratePrompt && onRegeneratePrompt) {
      onRegeneratePrompt(regeneratePrompt);
    }
  }, [onRegenerate, regeneratePrompt, onRegeneratePrompt]);

  const canRegenerate = Boolean(onRegenerate || (regeneratePrompt && onRegeneratePrompt));
  const branding = useAppBranding();
  const isUser = message.role === 'user';

  const allCharts = useMemo(
    () => (isUser ? [] : extractChartsFromMessage(message)),
    [message, isUser]
  );
  const attachedFiles = useMemo(
    () => (isUser ? [] : extractFilesFromMessage(message)),
    [message, isUser]
  );

  const contentStr = typeof message.content === 'string' ? message.content : '';
  const standaloneCharts = useMemo(
    () => allCharts.filter((url) => !contentStr.includes(url)),
    [allCharts, contentStr]
  );

  const normalizedBlocks = useMemo(
    () => (isUser ? [] : normalizeMessageBlocks(message)),
    [message, isUser]
  );

  const placementPlan = useMemo(
    () => buildChartPlacementPlan(normalizedBlocks, standaloneCharts),
    [normalizedBlocks, standaloneCharts]
  );

  if (isUser) {
    return <UserMessageBubble content={message.content} attachments={message.attachments} />;
  }

  const hasThoughts = Boolean(message.thought && message.thought.trim());
  const hasReasoningBlocks = normalizedBlocks.some((b) => b.type === 'reasoning_step');
  const hasAnswer = Boolean(contentStr.trim());
  const isStreaming = Boolean(message.isStreaming);

  return (
    <div className={styles.assistantRow}>
      <div className={styles.assistantAvatar}>
        <AgentLogo size={22} />
        <span className={styles.mobileAgentLabel}>{branding.name}</span>
      </div>

      <div className={styles.assistantContent}>
        {hasThoughts && !hasReasoningBlocks && (
          <ThinkingBox content={message.thought} isLive={isStreaming && !hasAnswer} />
        )}

        {normalizedBlocks.length > 0 && (
          <MessageBlocksView
            blocks={normalizedBlocks}
            todos={message.todos || []}
            isStreaming={isStreaming}
            hasStandaloneCharts={standaloneCharts.length > 0}
            placementPlan={placementPlan}
          />
        )}

        {isStreaming && normalizedBlocks.length === 0 && !hasAnswer && (
          <div className={styles.streamingRow}>
            <div className={`animate-spin ${styles.spinner}`} />
            <span>{message.statusText || 'Thinking & analyzing...'}</span>
          </div>
        )}

        {isStreaming && (normalizedBlocks.length > 0 || hasAnswer) && message.statusText && (
          <div
            style={{
              margin: '6px 0',
              fontSize: '0.73rem',
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-muted)',
            }}
          >
            {message.statusText}
          </div>
        )}

        {message.approvals &&
          message.approvals.length > 0 &&
          message.approvals.map((approval) => (
            <ToolApprovalCard key={approval.approval_id} approval={approval} />
          ))}

        {placementPlan.trailingCharts.length > 0 && (
          <div>
            <div className={styles.trailingChartsDivider} />
            {placementPlan.trailingCharts.map((chartUrl) => (
              <ChartDisplayCard key={chartUrl} chartUrl={chartUrl} />
            ))}
          </div>
        )}

        <FileAttachmentList files={attachedFiles} />

        {!isStreaming && message.usage && (
          <div
            style={{
              marginTop: '6px',
              fontSize: '0.69rem',
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-muted)',
            }}
          >
            {message.usage.model}
            {message.usage.fallback_used ? ' (fallback)' : ''} ·{' '}
            {message.usage.total_tokens.toLocaleString()} tok (
            {message.usage.prompt_tokens.toLocaleString()} in /{' '}
            {message.usage.completion_tokens.toLocaleString()} out) · {message.usage.duration_ms}ms
          </div>
        )}

        {!isStreaming && (hasAnswer || normalizedBlocks.length > 0) && (
          <MessageActionBar
            content={contentStr}
            onRegenerate={canRegenerate ? handleRegenerateClick : undefined}
          />
        )}
      </div>
    </div>
  );
});

export default ChatMessage;
