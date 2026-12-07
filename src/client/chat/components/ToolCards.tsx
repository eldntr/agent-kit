import React, { useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  ShieldAlert,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';
import { extractChartUrls, type PendingToolApproval } from '../../../shared';
import { useAppBranding } from '../../shell/AppBrandingContext';
import { Button } from '../../ui';

export interface SimpleToolTrace {
  id?: string;
  tool: string;
  input: unknown;
  output: unknown;
  status: 'running' | 'done';
}

const parseObject = (val: unknown): Record<string, unknown> | null => {
  if (!val) return null;
  if (typeof val === 'object') return val as Record<string, unknown>;
  if (typeof val === 'string') {
    try {
      const parsed: unknown = JSON.parse(val);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
};

const formatJson = (val: unknown): string => {
  if (!val) return 'None';
  if (typeof val === 'string') {
    try {
      return JSON.stringify(JSON.parse(val), null, 2);
    } catch {
      return val;
    }
  }
  return JSON.stringify(val, null, 2);
};

export function ToolTraceCard({
  toolName = '',
  input,
  output,
  isRunning = false,
}: {
  toolName?: string;
  input: unknown;
  output: unknown;
  isRunning?: boolean;
}) {
  const branding = useAppBranding();
  const parsedIn = parseObject(input);
  const parsedOut = parseObject(output);
  const cmd =
    typeof parsedIn?.command === 'string'
      ? parsedIn.command
      : typeof parsedIn?.code === 'string'
        ? parsedIn.code
        : null;
  const cmdLabel = typeof parsedIn?.command === 'string' ? 'Command' : 'Code';
  const [isOpen, setIsOpen] = useState(Boolean(cmd));

  const rawOut = typeof output === 'string' ? output : JSON.stringify(output || '');
  const chartUrl = extractChartUrls(rawOut)[0];
  const rawErr = rawOut.includes('[Exit code:') || rawOut.includes('Execution timed out');

  return (
    <div className="overflow-hidden rounded-md border border-zinc-800 bg-zinc-950/60">
      <button
        type="button"
        onClick={() => setIsOpen((p) => !p)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-zinc-900/60 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-900 text-zinc-400">
            <Terminal size={12} />
          </span>
          <span className="truncate font-mono font-semibold text-zinc-200">{toolName}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
          {isRunning ? (
            <span className="inline-flex items-center gap-1 text-amber-400">
              <Clock size={12} className="animate-spin" /> Running
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle2 size={12} /> Done
            </span>
          )}
          {isOpen ? (
            <ChevronDown size={14} className="text-zinc-500" />
          ) : (
            <ChevronRight size={14} className="text-zinc-500" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="space-y-2 border-t border-zinc-800/80 p-3 text-xs">
          {cmd ? (
            <>
              <div className="font-mono text-[10px] uppercase tracking-wide text-zinc-500">
                {cmdLabel}
              </div>
              <pre className="max-h-56 overflow-auto rounded border border-zinc-800 bg-[#09090b] p-2.5 font-mono text-[11px] text-zinc-200 whitespace-pre-wrap break-words">
                {cmd}
              </pre>
              {parsedOut ? (
                <div>
                  <div
                    className={`mb-1 font-mono text-[10px] uppercase tracking-wide ${
                      parsedOut.success === false ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    Execution Output{' '}
                    {parsedOut.duration_ms ? `(${String(parsedOut.duration_ms)} ms)` : ''}
                  </div>
                  <pre
                    className={`max-h-56 overflow-auto rounded border bg-[#09090b] p-2.5 font-mono text-[11px] whitespace-pre-wrap break-words ${
                      parsedOut.success === false
                        ? 'border-rose-500/30 text-rose-300'
                        : 'border-emerald-500/25 text-zinc-200'
                    }`}
                  >
                    {[
                      typeof parsedOut.stdout === 'string' ? parsedOut.stdout.trim() : '',
                      parsedOut.result ? `Result: ${String(parsedOut.result)}` : '',
                      typeof parsedOut.error === 'string' ? parsedOut.error : '',
                    ]
                      .filter(Boolean)
                      .join('\n') || '(No output)'}
                  </pre>
                </div>
              ) : (
                Boolean(rawOut.trim()) && (
                  <div>
                    <div
                      className={`mb-1 font-mono text-[10px] uppercase tracking-wide ${
                        rawErr ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      Execution Output
                    </div>
                    <pre
                      className={`max-h-56 overflow-auto rounded border bg-[#09090b] p-2.5 font-mono text-[11px] whitespace-pre-wrap break-words ${
                        rawErr
                          ? 'border-rose-500/30 text-rose-300'
                          : 'border-emerald-500/25 text-zinc-200'
                      }`}
                    >
                      {rawOut.trim()}
                    </pre>
                  </div>
                )
              )}
            </>
          ) : (
            <>
              <div className="font-mono text-[10px] uppercase tracking-wide text-zinc-500">
                Input
              </div>
              <pre className="max-h-48 overflow-auto rounded border border-zinc-800 bg-[#09090b] p-2.5 font-mono text-[11px] text-zinc-300 whitespace-pre-wrap break-words">
                {formatJson(input)}
              </pre>
              {Boolean(output) && (
                <div>
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-wide text-emerald-400">
                    Output
                  </div>
                  <pre className="max-h-56 overflow-auto rounded border border-emerald-500/25 bg-[#09090b] p-2.5 font-mono text-[11px] text-zinc-200 whitespace-pre-wrap break-words">
                    {formatJson(output)}
                  </pre>
                </div>
              )}
            </>
          )}

          {chartUrl && (
            <div className="pt-1">
              <div className="mb-1 font-mono text-[10px] uppercase tracking-wide text-zinc-500">
                Chart Output
              </div>
              <img
                src={chartUrl}
                alt={branding.chartAlt}
                className="max-h-72 rounded border border-zinc-800 bg-[#111114]"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ReasoningStepCard({
  title = '',
  thought = '',
  tools = [],
  isRunning = false,
}: {
  title?: string;
  thought?: string;
  tools?: SimpleToolTrace[];
  isRunning?: boolean;
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const isOpen = manualOpen ?? isRunning;
  const names = tools.map((t) => t.tool).filter(Boolean);
  const summaryTitle =
    title ||
    (!tools.length
      ? 'Thinking & analyzing...'
      : !names.length
        ? `Executing ${tools.length} tool${tools.length > 1 ? 's' : ''}`
        : names.length === 1
          ? `Executing ${names[0]}`
          : `Executing ${names.slice(0, 2).join(', ')}${
              names.length > 2 ? ` +${names.length - 2} more` : ''
            }`);
  const doneCount = tools.filter((t) => t.status === 'done' || Boolean(t.output)).length;

  return (
    <div
      className={`overflow-hidden rounded-lg border bg-[#111114] ${
        isRunning ? 'border-amber-500/35' : 'border-zinc-800'
      }`}
    >
      <button
        type="button"
        onClick={() => setManualOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-zinc-900/60 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-2">
          {isRunning ? (
            <Loader2 size={14} className="shrink-0 animate-spin text-amber-400" />
          ) : (
            <CheckCircle2 size={14} className="shrink-0 text-emerald-400" />
          )}
          <Brain size={13} className="shrink-0 text-zinc-400" />
          <span className="truncate font-medium text-zinc-200">{summaryTitle}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {tools.length > 0 && (
            <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {isRunning
                ? `${doneCount}/${tools.length} running`
                : `${tools.length} step${tools.length > 1 ? 's' : ''}`}
            </span>
          )}
          {isOpen ? (
            <ChevronDown size={14} className="text-zinc-500" />
          ) : (
            <ChevronRight size={14} className="text-zinc-500" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="space-y-2 border-t border-zinc-800/80 p-3">
          {thought.trim() && (
            <div className="rounded border border-zinc-800/80 bg-zinc-950/60 p-2.5 text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap">
              <div className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wide text-zinc-500">
                <Sparkles size={11} /> Stage Reasoning
              </div>
              {thought.trim()}
            </div>
          )}
          {tools.length > 0 && (
            <div className="space-y-1.5">
              {tools.map((t, idx) => (
                <ToolTraceCard
                  key={t.id || idx}
                  toolName={t.tool}
                  input={t.input}
                  output={t.output}
                  isRunning={t.status === 'running' && isRunning}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ToolApprovalCard({
  approval,
  onResolveApproval,
}: {
  approval: PendingToolApproval;
  onResolveApproval?: (approvalId: string, approved: boolean, note?: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  let inputPreview = '';
  try {
    inputPreview = JSON.stringify(approval.input ?? {}, null, 2);
  } catch {
    inputPreview = String(approval.input ?? '');
  }
  if (inputPreview.length > 360) inputPreview = `${inputPreview.slice(0, 357)}...`;

  const isPending = approval.status === 'pending';
  const isApproved = approval.status === 'approved';
  const borderCls = isPending
    ? 'border-amber-500/40'
    : isApproved
      ? 'border-emerald-500/35'
      : 'border-rose-500/35';

  const submit = async (approved: boolean) => {
    if (!onResolveApproval) return;
    const cleanNote = note.trim() || undefined;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await onResolveApproval(approval.approval_id, approved, cleanNote);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit approval decision');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`my-2.5 rounded-lg border bg-[#111114] px-3.5 py-3 ${borderCls}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          {isPending ? (
            <ShieldAlert size={15} className="text-amber-400" />
          ) : isApproved ? (
            <CheckCircle2 size={15} className="text-emerald-400" />
          ) : (
            <XCircle size={15} className="text-rose-400" />
          )}
          <span>
            Tool Approval: <code className="font-mono text-zinc-200">{approval.tool}</code>
          </span>
        </div>
        <span
          className={`font-mono text-[11px] uppercase ${
            isPending ? 'text-amber-400' : isApproved ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {approval.status}
        </span>
      </div>

      <pre className="mb-2 max-h-40 overflow-y-auto rounded border border-zinc-800/80 bg-[#09090b] px-2.5 py-2 font-mono text-[11px] text-zinc-300 whitespace-pre-wrap break-words">
        {inputPreview}
      </pre>

      {errorMsg && <div className="mb-1.5 text-xs text-rose-400">{errorMsg}</div>}

      {isPending && (
        <>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={submitting}
            placeholder="Optional note or rejection reason for the agent..."
            aria-label="Approval note"
            className="mb-2 w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600 disabled:opacity-55"
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={submitting}
              onClick={() => submit(true)}
            >
              {submitting ? 'Submitting...' : 'Approve'}
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={submitting}
              onClick={() => submit(false)}
            >
              {submitting ? 'Submitting...' : 'Reject'}
            </Button>
          </div>
        </>
      )}

      {!isPending && approval.note && <div className="text-xs text-zinc-400">{approval.note}</div>}
    </div>
  );
}
