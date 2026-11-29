/**
 * Domain-Agnostic Stage Gate & Domain Classification Logic.
 * Groups tools into logical single-domain batches without hardcoding domain brands.
 */

const PLAN_TOOLS = new Set(['manage_todos', 'activate_skill']);
const SANDBOX_TOOLS = new Set(['run_python_sandbox', 'run_linux_sandbox']);
const MEMORY_TOOLS = new Set([
  'remember_in_session',
  'forget_in_session',
  'save_user_memory',
  'search_user_memory',
  'delete_user_memory',
]);

export function getToolDomain(toolName: string): string {
  const lower = (toolName || '').trim().toLowerCase();
  if (PLAN_TOOLS.has(lower)) return 'plan';
  if (SANDBOX_TOOLS.has(lower)) return 'sandbox';
  if (lower === 'serp_search') return 'search';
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
 * max 2 for read/MCP lookups) so the agent observes outputs before chaining next stages.
 */
export function selectSingleStageToolBatch<T extends { name: string }>(
  rawCalls: T[]
): { activeBatch: T[]; droppedCount: number } {
  if (rawCalls.length <= 1) {
    return { activeBatch: rawCalls, droppedCount: 0 };
  }
  const firstDomain = getToolDomain(rawCalls[0].name);
  const singleShotDomains = new Set([
    'plan',
    'sandbox',
    'search',
    'delegate',
  ]);
  const maxPerStage = singleShotDomains.has(firstDomain) ? 1 : 2;

  const activeBatch: T[] = [];
  for (const tc of rawCalls) {
    if (getToolDomain(tc.name) === firstDomain && activeBatch.length < maxPerStage) {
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
