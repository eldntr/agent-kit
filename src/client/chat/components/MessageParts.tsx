import React, { useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  ListTodo,
  Loader2,
  Pencil,
  RotateCcw,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
} from 'lucide-react';
import type { AttachedFile, ChatAttachment, TodoItem } from '../../../shared';
import { useAppBranding } from '../../shell/AppBrandingContext';
import { useCopyToClipboard } from '../../useBrowserHooks';

export function UserMessageBubble({
  content,
  attachments,
  isStreaming = false,
  onEdit,
}: {
  content: string;
  attachments?: ChatAttachment[];
  isStreaming?: boolean;
  onEdit?: (editedContent: string) => void;
}) {
  const { copiedKey, copy } = useCopyToClipboard(1500);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const copied = copiedKey === 'user-msg';

  const startEdit = () => {
    setDraft(content);
    setIsEditing(true);
  };

  const commitEdit = () => {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming || !onEdit) return;
    setIsEditing(false);
    onEdit(trimmed);
  };

  if (isEditing) {
    return (
      <div className="flex justify-end">
        <div className="w-full max-w-[85%] sm:max-w-[75%] rounded-xl border border-zinc-700 bg-zinc-900 p-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setIsEditing(false);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitEdit();
              }
            }}
            rows={3}
            autoFocus
            aria-label="Edit prompt"
            className="w-full resize-y rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-sm text-zinc-100 outline-none focus:border-zinc-600"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="rounded-md border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!draft.trim() || isStreaming}
              onClick={commitEdit}
              className="rounded-md bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-950 hover:bg-white disabled:opacity-50 cursor-pointer"
            >
              Save &amp; Send
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col items-end">
      <div className="max-w-[85%] sm:max-w-[75%] rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-100 whitespace-pre-wrap break-words">
        <div>{content}</div>
        {attachments && attachments.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {attachments.map((att, idx) =>
              att.data_url ? (
                <img
                  key={`${att.name}-${idx}`}
                  src={att.data_url}
                  alt={att.name}
                  className="max-h-24 max-w-36 rounded border border-zinc-800 object-cover"
                />
              ) : (
                <span
                  key={`${att.name}-${idx}`}
                  className="rounded border border-zinc-800 bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400"
                >
                  📄 {att.name}
                </span>
              )
            )}
          </div>
        )}
      </div>

      <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <button
          type="button"
          onClick={() => copy(content, 'user-msg')}
          title="Copy prompt"
          aria-label="Copy prompt"
          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200 cursor-pointer ${
            copied ? 'text-emerald-400' : ''
          }`}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied && <span>Copied</span>}
        </button>
        {onEdit && !isStreaming && (
          <button
            type="button"
            onClick={startEdit}
            title="Edit prompt"
            aria-label="Edit prompt"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200 cursor-pointer"
          >
            <Pencil size={12} />
          </button>
        )}
      </div>
    </div>
  );
}

export function ChartDisplayCard({
  chartUrl,
  title = 'Quantitative Chart',
}: {
  chartUrl: string;
  title?: string;
}) {
  const branding = useAppBranding();
  return (
    <div className="my-3 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-zinc-200">
          <TrendingUp size={13} className="text-emerald-400" />
          <span>{title}</span>
        </div>
        <a
          href={chartUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-800"
        >
          <span>Open</span>
          <ExternalLink size={11} />
        </a>
      </div>
      <div className="flex justify-center bg-[#09090b] p-2">
        <img src={chartUrl} alt={title} className="max-h-96 max-w-full rounded object-contain" />
      </div>
      <div className="flex items-center justify-between border-t border-zinc-800 px-3 py-1.5 font-mono text-[10px] text-zinc-500">
        <span>Generated via Python Sandbox</span>
        <span>{branding.sandboxLabel}</span>
      </div>
    </div>
  );
}

export function FileAttachmentList({ files }: { files: AttachedFile[] }) {
  if (!files.length) return null;
  return (
    <div className="mt-2.5 space-y-1.5">
      {files.map((file) => {
        const tone =
          file.type === 'csv'
            ? 'text-emerald-400'
            : file.type === 'json'
              ? 'text-amber-400'
              : 'text-sky-400';
        return (
          <div
            key={file.name}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-800 bg-[#111114] px-3 py-2"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-900 ${tone}`}
              >
                <FileText size={15} />
              </div>
              <div className="min-w-0">
                <div className="truncate font-mono text-xs font-semibold text-zinc-100">
                  {file.name}
                </div>
                <div className="font-mono text-[10px] text-zinc-500">
                  Session Artifact • MongoDB &amp; Sandbox Cache
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className={`rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${tone}`}
              >
                {file.type}
              </span>
              <a
                href={file.url}
                download={file.name}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] font-semibold text-zinc-100 hover:bg-zinc-800"
              >
                <Download size={12} /> Download
              </a>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MessageActionBar({
  content,
  alwaysVisible = false,
  onRegenerate,
}: {
  content: string;
  alwaysVisible?: boolean;
  onRegenerate?: () => void;
}) {
  const { copiedKey, copy } = useCopyToClipboard(2000);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  const copied = copiedKey === 'message';
  const btnCls =
    'inline-flex items-center gap-1 rounded px-1.5 py-1 font-mono text-[11px] text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200 cursor-pointer';
  const visibilityCls = alwaysVisible
    ? 'opacity-100'
    : 'opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100';

  return (
    <div className={`mt-3 flex items-center gap-1 pt-1 ${visibilityCls}`}>
      <button
        type="button"
        onClick={() => copy(content, 'message')}
        title="Copy response"
        className={`${btnCls} ${copied ? 'text-emerald-400' : ''}`}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied && <span>Copied</span>}
      </button>
      <button
        type="button"
        onClick={() => setFeedback((p) => (p === 'up' ? null : 'up'))}
        title="Good response"
        className={`${btnCls} ${feedback === 'up' ? 'text-sky-400' : ''}`}
      >
        <ThumbsUp size={14} />
      </button>
      <button
        type="button"
        onClick={() => setFeedback((p) => (p === 'down' ? null : 'down'))}
        title="Poor response"
        className={`${btnCls} ${feedback === 'down' ? 'text-rose-400' : ''}`}
      >
        <ThumbsDown size={14} />
      </button>
      {onRegenerate && (
        <button type="button" onClick={onRegenerate} title="Regenerate response" className={btnCls}>
          <RotateCcw size={14} />
        </button>
      )}
    </div>
  );
}

export function ThinkingBox({
  content = '',
  isLive = false,
}: {
  content?: string;
  isLive?: boolean;
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const isOpen = manualOpen ?? isLive;
  if (!content.trim()) return null;
  return (
    <div className="mb-2.5 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
      <button
        type="button"
        onClick={() => setManualOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900/60 cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          {isLive ? (
            <Sparkles size={14} className="animate-spin text-amber-400" />
          ) : (
            <Brain size={14} />
          )}
          <span>{isLive ? 'Thinking (Live)...' : 'Thought Process'}</span>
        </span>
        <span className="flex items-center gap-1 text-[11px] text-zinc-500">
          {isOpen ? 'Collapse' : 'Expand'}
          {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
      </button>
      {isOpen && (
        <div className="border-t border-zinc-800 px-3 py-2.5 text-xs leading-relaxed text-zinc-400 whitespace-pre-wrap">
          {content}
        </div>
      )}
    </div>
  );
}

export function TodoListCard({ todos = [] }: { todos?: TodoItem[] }) {
  if (!todos.length) return null;
  const doneCount = todos.filter((t) => t?.status === 'completed').length;
  const pct = Math.round((doneCount / todos.length) * 100);
  const allDone = doneCount === todos.length;

  return (
    <div className="my-2.5 rounded-lg border border-zinc-800 bg-[#111114] p-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
          <ListTodo size={14} className="text-zinc-400" />
          <span>Session Plan</span>
        </div>
        <span className={`font-mono text-[11px] ${allDone ? 'text-emerald-400' : 'text-zinc-400'}`}>
          {doneCount}/{todos.length} ({pct}%)
        </span>
      </div>
      <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
        <div
          className={`h-full transition-all ${allDone ? 'bg-emerald-500' : 'bg-zinc-200'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="space-y-1">
        {todos.map((item, idx) => {
          const st = item?.status || 'pending';
          const label =
            typeof item === 'string'
              ? item
              : item?.task ||
                item?.title ||
                item?.content ||
                item?.name ||
                item?.description ||
                `Step ${idx + 1}`;
          return (
            <div key={item?.id ?? idx} className="flex items-start gap-2 text-xs text-zinc-300">
              {st === 'completed' ? (
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-400" />
              ) : st === 'in_progress' ? (
                <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin text-amber-400" />
              ) : (
                <Circle size={14} className="mt-0.5 shrink-0 text-zinc-600" />
              )}
              <span className={st === 'completed' ? 'text-zinc-500 line-through' : ''}>
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function UniversalJsonCard({ data, rawJson }: { data: unknown; rawJson: string }) {
  const [expanded, setExpanded] = useState(true);
  const { copiedKey, copy } = useCopyToClipboard(1500);
  const formatted = rawJson || JSON.stringify(data, null, 2);
  const copied = copiedKey === 'json';

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/60 px-3 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-zinc-300 cursor-pointer"
        >
          <FileJson size={13} className="text-amber-400" />
          <span>Structured JSON</span>
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <button
          type="button"
          onClick={() => copy(formatted, 'json')}
          className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
        >
          {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {expanded && (
        <pre className="max-h-72 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-zinc-200 whitespace-pre-wrap break-words">
          {formatted}
        </pre>
      )}
    </div>
  );
}
