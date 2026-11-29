import crypto from 'crypto';

export type ApprovalMode = 'off' | 'side_effects' | 'all';

export interface ApprovalDecision {
  approved: boolean;
  note?: string;
}

interface PendingApprovalEntry {
  id: string;
  userId: string;
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
  createdAt: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (decision: ApprovalDecision) => void;
}

declare global {
  // eslint-disable-next-line no-var
  var _pendingToolApprovals: Map<string, PendingApprovalEntry> | undefined;
}

function getApprovalMap(): Map<string, PendingApprovalEntry> {
  if (!global._pendingToolApprovals) {
    global._pendingToolApprovals = new Map<string, PendingApprovalEntry>();
  }
  return global._pendingToolApprovals;
}

const SIDE_EFFECT_BUILTIN_TOOLS = new Set([
  'run_linux_sandbox',
  'run_python_sandbox',
]);

const SIDE_EFFECT_MCP_RE =
  /(?:^|_)(?:order|trade|buy|sell|execute|transfer|withdraw|deposit|cancel|close|delete|remove|drop|write|create|update|send|post|dispatch|modify)(?:_|$)/i;

/**
 * Determines whether executing `toolName` requires interactive user approval under `mode`.
 */
export function doesToolRequireApproval(params: {
  toolName: string;
  mode: ApprovalMode;
  explicitRequiresApproval?: boolean;
}): boolean {
  const { toolName, mode, explicitRequiresApproval } = params;
  if (mode === 'off') return false;
  if (mode === 'all') return true;

  if (typeof explicitRequiresApproval === 'boolean') {
    return explicitRequiresApproval;
  }

  const lower = (toolName || '').trim().toLowerCase();
  if (SIDE_EFFECT_BUILTIN_TOOLS.has(lower)) return true;
  return SIDE_EFFECT_MCP_RE.test(lower);
}

export function createPendingApproval(params: {
  userId: string;
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
}): { approvalId: string; promise: Promise<ApprovalDecision> } {
  const map = getApprovalMap();
  const approvalId = `apr_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const timeoutMs = params.timeoutMs ?? 120_000;

  let settled = false;
  const promise = new Promise<ApprovalDecision>((resolve) => {
    const cleanup = () => {
      map.delete(approvalId);
      params.signal?.removeEventListener('abort', onAbort);
    };

    const finish = (decision: ApprovalDecision) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(decision);
    };

    const onAbort = () => {
      finish({ approved: false, note: 'Execution aborted by client.' });
    };

    const timer = setTimeout(() => {
      finish({
        approved: false,
        note: `Tool approval timed out after ${Math.round(timeoutMs / 1000)}s.`,
      });
    }, timeoutMs);
    timer.unref?.();

    if (params.signal?.aborted) {
      finish({ approved: false, note: 'Execution aborted by client.' });
      return;
    }

    params.signal?.addEventListener('abort', onAbort, { once: true });

    map.set(approvalId, {
      id: approvalId,
      userId: (params.userId || 'default').trim() || 'default',
      sessionId: params.sessionId || 'ephemeral',
      tool: params.tool,
      input: params.input,
      createdAt: Date.now(),
      timer,
      resolve: finish,
    });
  });

  return { approvalId, promise };
}

export function resolvePendingApproval(params: {
  approvalId: string;
  userId: string;
  approved: boolean;
  note?: string;
}): 'resolved' | 'not_found' | 'forbidden' {
  const map = getApprovalMap();
  const entry = map.get(params.approvalId.trim());
  if (!entry) return 'not_found';

  const caller = (params.userId || 'default').trim() || 'default';
  if (entry.userId !== caller) {
    return 'forbidden';
  }

  entry.resolve({
    approved: Boolean(params.approved),
    note: typeof params.note === 'string' ? params.note.trim() : undefined,
  });
  return 'resolved';
}
