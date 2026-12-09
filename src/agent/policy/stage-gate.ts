/**
 * Metadata-Driven Stage Gate & Domain Classification Logic.
 * Reads explicit tool `domain` metadata first, falling back to generic prefix/built-in heuristics.
 */

const PLAN_TOOLS = new Set(['manage_todos', 'activate_skill']);
const SANDBOX_TOOLS = new Set(['run_python_sandbox', 'run_linux_sandbox']);
const WEB_TOOLS = new Set(['serp_search', 'web_fetch', 'web_search']);
const MEMORY_TOOLS = new Set([
  'remember_in_session',
  'forget_in_session',
  'save_user_memory',
  'search_user_memory',
  'delete_user_memory',
]);
const SINGLE_SHOT_DOMAINS = new Set(['plan', 'sandbox', 'search', 'web', 'delegate']);

export function getToolDomain(toolName: string, toolDomains?: ReadonlyMap<string, string>): string {
  const lower = (toolName || '').trim().toLowerCase();
  const explicit = toolDomains?.get(lower) ?? toolDomains?.get(toolName);
  if (explicit) return explicit;

  if (PLAN_TOOLS.has(lower)) return 'plan';
  if (SANDBOX_TOOLS.has(lower)) return 'sandbox';
  if (WEB_TOOLS.has(lower)) return 'web';
  if (MEMORY_TOOLS.has(lower)) return 'memory';
  if (lower === 'delegate_subagent') return 'delegate';

  const underscoreIdx = lower.indexOf('_');
  if (underscoreIdx > 0) {
    return `mcp:${lower.slice(0, underscoreIdx)}`;
  }
  return `other_${lower}`;
}

/**
 * Selects a contiguous batch from a single domain per LLM turn (max 1 for heavy stages,
 * max 2 for read/HTTP/MCP lookups) so the agent observes outputs before chaining next stages.
 */
export function selectSingleStageToolBatch<T extends { name: string }>(
  rawCalls: T[],
  toolDomains?: ReadonlyMap<string, string>
): { activeBatch: T[]; droppedCount: number } {
  if (rawCalls.length <= 1) {
    return { activeBatch: rawCalls, droppedCount: 0 };
  }
  const firstDomain = getToolDomain(rawCalls[0].name, toolDomains);
  const maxPerStage = SINGLE_SHOT_DOMAINS.has(firstDomain) ? 1 : 2;

  const activeBatch: T[] = [];
  for (const tc of rawCalls) {
    if (getToolDomain(tc.name, toolDomains) === firstDomain && activeBatch.length < maxPerStage) {
      activeBatch.push(tc);
    } else {
      break;
    }
  }

  return {
    activeBatch,
    droppedCount: rawCalls.length - activeBatch.length,
  };
}
