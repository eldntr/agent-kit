import React, { useMemo } from 'react';
import type { AIMessage, Interrupt, Message, ToolCallWithResult } from '@langchain/langgraph-sdk';
import { RotateCcw } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type {
  ArtifactRef,
  ChatAttachment,
  MessageUsage,
  PendingToolApproval,
  TodoItem,
} from '../../../shared';
import { useAppBranding } from '../../shell/AppBrandingContext';
import { AgentLogo } from '../../ui';
import {
  extractChartsFromMessage,
  extractFilesFromMessage,
  parseContentSegments,
  splitThinkBlocks,
  stabilizeStreamingMarkdown,
} from '../content-parser';
import {
  type ActiveTurnMeta,
  extractMessageText,
  findPrecedingUserPrompt,
} from '../hooks/useChatEngine';
import { MarkdownCodeBlock } from './MarkdownCodeBlock';
import {
  ChartDisplayCard,
  FileAttachmentList,
  MessageActionBar,
  ThinkingBox,
  TodoListCard,
  UniversalJsonCard,
  UserMessageBubble,
} from './MessageParts';
import { ReasoningStepCard, type SimpleToolTrace, ToolApprovalCard } from './ToolCards';

type ResolveApprovalFn = (
  approvalId: string,
  approved: boolean,
  note?: string,
  tool?: string
) => Promise<void>;

function containsChartImage(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const el = node as {
    type?: string;
    tagName?: string;
    properties?: Record<string, unknown>;
    children?: unknown[];
  };
  const src = el.properties?.src;
  if (
    el.type === 'element' &&
    el.tagName === 'img' &&
    typeof src === 'string' &&
    (src.startsWith('/charts/') || src.includes('chart'))
  ) {
    return true;
  }
  return Array.isArray(el.children) && el.children.some(containsChartImage);
}

function MarkdownSegment({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  const displayContent = isStreaming ? stabilizeStreamingMarkdown(content) : content;
  return (
    <div className="agent-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          p: ({ node, children, ...props }) =>
            containsChartImage(node) ? (
              <div className="agent-prose-block">{children}</div>
            ) : (
              <p {...props}>{children}</p>
            ),
          a: ({ href, children, ...props }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
              {children}
            </a>
          ),
          pre: ({ children }) => <MarkdownCodeBlock>{children}</MarkdownCodeBlock>,
          table: ({ children, ...props }) => (
            <div className="agent-table-wrap">
              <table {...props}>{children}</table>
            </div>
          ),
          img: ({ src, alt }) => {
            if (typeof src !== 'string' || !src) return null;
            if (src.startsWith('/charts/') || src.includes('chart')) {
              return <ChartDisplayCard chartUrl={src} title={alt || 'Quantitative Chart'} />;
            }
            return <img src={src} alt={alt || ''} />;
          },
        }}
      >
        {displayContent}
      </ReactMarkdown>
    </div>
  );
}

function mapToolCalls(toolCalls: ToolCallWithResult[]): SimpleToolTrace[] {
  return toolCalls.map((tc) => ({
    id: tc.id,
    tool: tc.call.name,
    input: tc.call.args,
    output: tc.result ? tc.result.content : null,
    status: tc.state === 'pending' ? 'running' : 'done',
  }));
}

function normalizeInterruptApproval(intr: Interrupt<PendingToolApproval>): PendingToolApproval {
  const val = (intr.value || {}) as Record<string, any>;
  return {
    approval_id: String(val.approval_id || intr.id || val.tool_call_id || 'hitl'),
    tool: String(val.tool || val.name || 'tool'),
    input: val.input ?? val.args ?? {},
    status: (val.status as PendingToolApproval['status']) || 'pending',
    note: typeof val.note === 'string' ? val.note : undefined,
    tool_call_id: typeof val.tool_call_id === 'string' ? val.tool_call_id : undefined,
  };
}

export const ChatMessage = React.memo(function ChatMessage({
  message,
  toolCalls,
  turnMeta,
  isLastAi,
  isStreaming,
  interrupts = [],
  userAttachments,
  regeneratePrompt,
  onRegeneratePrompt,
  onResolveApproval,
}: {
  message: Message;
  toolCalls: ToolCallWithResult[];
  turnMeta?: ActiveTurnMeta;
  isLastAi: boolean;
  isStreaming: boolean;
  interrupts?: Interrupt<PendingToolApproval>[];
  userAttachments?: ChatAttachment[];
  regeneratePrompt?: string;
  onRegeneratePrompt?: (prompt: string, attachments?: ChatAttachment[]) => void;
  onResolveApproval?: ResolveApprovalFn;
}) {
  const branding = useAppBranding();

  const isAi = message.type === 'ai';
  const rawText = isAi ? extractMessageText(message.content) : '';
  const { thought: tagThought, answer } = useMemo(() => splitThinkBlocks(rawText), [rawText]);
  const kwReasoning =
    isAi && typeof message.additional_kwargs?.reasoning_content === 'string'
      ? message.additional_kwargs.reasoning_content
      : '';
  const combinedThought = [kwReasoning, tagThought].filter(Boolean).join('\n\n');

  const meta = ((isAi ? message.response_metadata : undefined) || {}) as {
    usage?: MessageUsage;
    artifacts?: ArtifactRef[];
    todos?: TodoItem[];
  };
  const artifacts =
    (isLastAi && turnMeta?.artifacts.length ? turnMeta.artifacts : meta.artifacts) || [];
  const todos = (isLastAi && turnMeta?.todos.length ? turnMeta.todos : meta.todos) || [];
  const usage = (isLastAi && turnMeta?.usage) || meta.usage;
  const liveStatus = isLastAi ? turnMeta?.statusText : undefined;

  const mappedTools = useMemo(() => mapToolCalls(toolCalls), [toolCalls]);
  const toolOutputs = useMemo(() => mappedTools.map((t) => t.output), [mappedTools]);
  const segments = useMemo(() => parseContentSegments(answer), [answer]);
  const allCharts = useMemo(
    () => extractChartsFromMessage({ artifacts, toolOutputs }),
    [artifacts, toolOutputs]
  );
  const standaloneCharts = useMemo(
    () => allCharts.filter((url) => !answer.includes(url)),
    [allCharts, answer]
  );
  const attachedFiles = useMemo(
    () => extractFilesFromMessage({ content: answer, artifacts, toolOutputs }),
    [answer, artifacts, toolOutputs]
  );

  const pendingApprovals = useMemo(
    () => (isLastAi ? interrupts.map(normalizeInterruptApproval) : []),
    [isLastAi, interrupts]
  );

  if (message.type === 'tool') return null;
  if (message.type === 'human') {
    return (
      <UserMessageBubble
        content={extractMessageText(message.content)}
        attachments={userAttachments}
        isStreaming={isStreaming}
        onEdit={
          onRegeneratePrompt ? (edited) => onRegeneratePrompt(edited, userAttachments) : undefined
        }
      />
    );
  }
  if (!isAi) return null;
  const hasPendingApproval = pendingApprovals.some((a) => a.status === 'pending');
  const activeStreaming = isLastAi && isStreaming;
  const toolsRunning = activeStreaming && mappedTools.some((t) => t.status === 'running');

  return (
    <div className="group flex items-start gap-3">
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <AgentLogo size={22} />
        <span className="text-xs font-semibold text-zinc-400 md:hidden">{branding.name}</span>
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        {combinedThought && (
          <ThinkingBox
            content={combinedThought}
            isLive={activeStreaming && !answer.trim() && mappedTools.length === 0}
          />
        )}

        {mappedTools.length > 0 && (
          <ReasoningStepCard tools={mappedTools} isRunning={toolsRunning} />
        )}

        {todos.length > 0 && <TodoListCard todos={todos} />}

        {answer.trim() && (
          <div className="space-y-2">
            {segments.map((seg, sIdx) =>
              seg.type === 'json_card' ? (
                <UniversalJsonCard key={`json-${sIdx}`} data={seg.data} rawJson={seg.raw} />
              ) : (
                <MarkdownSegment
                  key={`md-${sIdx}`}
                  content={seg.content}
                  isStreaming={activeStreaming}
                />
              )
            )}
          </div>
        )}

        {activeStreaming && !answer.trim() && mappedTools.length === 0 && (
          <div className="flex items-center gap-2 py-1 text-xs text-zinc-400">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-200" />
            <span>{liveStatus || 'Thinking & analyzing...'}</span>
          </div>
        )}

        {(activeStreaming || hasPendingApproval) &&
          liveStatus &&
          (mappedTools.length > 0 || answer.trim() || hasPendingApproval) && (
            <div className="my-1.5 font-mono text-[11px] text-zinc-500">{liveStatus}</div>
          )}

        {pendingApprovals.map((approval) => (
          <ToolApprovalCard
            key={approval.approval_id}
            approval={approval}
            onResolveApproval={
              onResolveApproval
                ? (approvalId, approved, note) =>
                    onResolveApproval(approvalId, approved, note, approval.tool)
                : undefined
            }
          />
        ))}

        {standaloneCharts.length > 0 && (
          <div className="pt-2">
            {standaloneCharts.map((url) => (
              <ChartDisplayCard key={url} chartUrl={url} />
            ))}
          </div>
        )}

        <FileAttachmentList files={attachedFiles} />

        {!activeStreaming && usage && (
          <div className="pt-1 font-mono text-[11px] text-zinc-500">
            {usage.model}
            {usage.fallback_used ? ' (fallback)' : ''} · {usage.total_tokens.toLocaleString()} tok (
            {usage.prompt_tokens.toLocaleString()} in / {usage.completion_tokens.toLocaleString()}{' '}
            out) · {usage.duration_ms}ms
          </div>
        )}

        {!activeStreaming && !hasPendingApproval && (answer.trim() || mappedTools.length > 0) && (
          <MessageActionBar
            content={answer}
            alwaysVisible={isLastAi}
            onRegenerate={
              regeneratePrompt && onRegeneratePrompt
                ? () => onRegeneratePrompt(regeneratePrompt)
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
});

export default function MessageList({
  messages,
  getToolCalls,
  interrupts,
  turnMeta,
  attachmentsByMsgId,
  streamError,
  canRetry = false,
  isStreaming,
  onRegeneratePrompt,
  onRetry,
  onResolveApproval,
}: {
  messages: Message[];
  getToolCalls: (msg: AIMessage) => ToolCallWithResult[];
  interrupts: Interrupt<PendingToolApproval>[];
  turnMeta: ActiveTurnMeta;
  attachmentsByMsgId: Record<string, ChatAttachment[]>;
  streamError: string | null;
  canRetry?: boolean;
  isStreaming: boolean;
  onRegeneratePrompt: (prompt: string, attachments?: ChatAttachment[]) => void;
  onRetry?: () => void;
  onResolveApproval?: ResolveApprovalFn;
}) {
  let lastAiIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === 'ai') {
      lastAiIndex = i;
      break;
    }
  }

  return (
    <div className="space-y-6">
      {messages.map((msg, idx) => {
        const prompt = msg.type === 'ai' ? findPrecedingUserPrompt(messages, idx) : undefined;
        const toolCalls = msg.type === 'ai' ? getToolCalls(msg as AIMessage) : [];
        return (
          <ChatMessage
            key={msg.id || `msg-${idx}`}
            message={msg}
            toolCalls={toolCalls}
            turnMeta={idx === lastAiIndex ? turnMeta : undefined}
            isLastAi={idx === lastAiIndex}
            isStreaming={isStreaming}
            interrupts={idx === lastAiIndex ? interrupts : []}
            userAttachments={msg.id ? attachmentsByMsgId[msg.id] : undefined}
            regeneratePrompt={prompt}
            onRegeneratePrompt={msg.type === 'human' || prompt ? onRegeneratePrompt : undefined}
            onResolveApproval={onResolveApproval}
          />
        );
      })}

      {streamError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          <div>
            <strong>Error:</strong> {streamError}
          </div>
          {canRetry && onRetry && !isStreaming && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 font-mono text-[11px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25 cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
