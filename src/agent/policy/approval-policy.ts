export type ApprovalMode = 'off' | 'side_effects' | 'all';

export interface ApprovalDecision {
  approved: boolean;
  note?: string;
}

const SIDE_EFFECT_BUILTIN_TOOLS = new Set(['run_linux_sandbox', 'run_python_sandbox']);

const SIDE_EFFECT_MCP_RE =
  /(?:^|_)(?:order|trade|buy|sell|execute|transfer|withdraw|deposit|cancel|close|delete|remove|drop|write|create|update|send|post|dispatch|modify)(?:_|$)/i;

/**
 * Pure domain policy determining whether executing `toolName` requires interactive approval under `mode`.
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
