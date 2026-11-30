import type { MessageBlock, ReasoningStepBlock, TextBlock, ToolTraceItem } from './chat';

export function stripThinkTags(text: string): string {
  return String(text || '').replace(/<\/?think>/gi, '');
}

/**
 * Pure immutable reducer appending a thought chunk into the latest running `reasoning_step` block,
 * or starting a new `reasoning_step` block.
 */
export function appendThoughtToBlocks(
  blocks: readonly MessageBlock[],
  thoughtChunk: string
): { blocks: MessageBlock[]; cleaned: string } {
  const cleaned = stripThinkTags(thoughtChunk);
  if (!cleaned) {
    return { blocks: [...blocks], cleaned: '' };
  }

  const next = [...blocks];
  const last = next[next.length - 1];

  if (last && last.type === 'reasoning_step') {
    next[next.length - 1] = {
      ...last,
      id: last.id || `rstep-${Date.now()}-${next.length - 1}`,
      thought: (last.thought || '') + cleaned,
      tools: [...(last.tools || [])],
      status: 'running',
    };
  } else {
    const step: ReasoningStepBlock = {
      type: 'reasoning_step',
      id: `rstep-${Date.now()}-${next.length}`,
      thought: cleaned,
      tools: [],
      status: 'running',
    };
    next.push(step);
  }

  return { blocks: next, cleaned };
}

/**
 * Pure immutable reducer appending a tool action into the active `reasoning_step` block,
 * and inserting a `todo` block placeholder when `manage_todos` is invoked.
 */
export function appendToolActionToBlocks(
  blocks: readonly MessageBlock[],
  toolItem: ToolTraceItem
): MessageBlock[] {
  const next = [...blocks];
  const last = next[next.length - 1];
  const normalizedItem: ToolTraceItem = { ...toolItem };

  if (last && last.type === 'reasoning_step') {
    next[next.length - 1] = {
      ...last,
      id: last.id || `rstep-${Date.now()}-${next.length - 1}`,
      thought: last.thought || '',
      tools: [...(last.tools || []), normalizedItem],
      status: 'running',
    };
  } else {
    next.push({
      type: 'reasoning_step',
      id: `rstep-${Date.now()}-${next.length}`,
      thought: '',
      tools: [normalizedItem],
      status: 'running',
    });
  }

  if (normalizedItem.tool === 'manage_todos' && !next.some((b) => b.type === 'todo')) {
    next.push({ type: 'todo' });
  }

  return next;
}

/**
 * Pure immutable reducer attaching a tool observation output.
 * Matches by explicit `toolId` first across all `reasoning_step` blocks; falls back to the most recent
 * `running` tool only when `toolId` is absent or unmatched.
 */
export function applyToolObservationToBlocks(
  blocks: readonly MessageBlock[],
  toolId: string | undefined,
  output: unknown,
  isLastInBatch = true
): MessageBlock[] {
  const next = [...blocks];

  const tryMatch = (matchByIdOnly: boolean): boolean => {
    for (let i = next.length - 1; i >= 0; i--) {
      const block = next[i];
      if (block.type !== 'reasoning_step') continue;

      const stepTools = [...(block.tools || [])];
      let matchedIndex = -1;
      for (let j = stepTools.length - 1; j >= 0; j--) {
        if (matchByIdOnly) {
          if (toolId && stepTools[j].id === toolId) {
            matchedIndex = j;
            break;
          }
        } else if (stepTools[j].status === 'running') {
          matchedIndex = j;
          break;
        }
      }

      if (matchedIndex !== -1) {
        stepTools[matchedIndex] = { ...stepTools[matchedIndex], output, status: 'done' };
        const allDone = stepTools.every((t) => t.status === 'done');
        next[i] = {
          ...block,
          tools: stepTools,
          status: allDone && isLastInBatch ? 'done' : 'running',
        };
        return true;
      }
    }
    return false;
  };

  if (toolId) {
    if (tryMatch(true)) return next;
  }
  tryMatch(false);
  return next;
}

/**
 * Marks all currently running `reasoning_step` blocks as `done`.
 */
export function markRunningStepsDoneInBlocks(
  blocks: readonly MessageBlock[],
  settleTools = false
): MessageBlock[] {
  let changed = false;
  const next = blocks.map((b) => {
    if (b.type === 'reasoning_step' && b.status === 'running') {
      changed = true;
      return {
        ...b,
        status: 'done' as const,
        ...(settleTools
          ? { tools: (b.tools || []).map((t) => ({ ...t, status: 'done' as const })) }
          : {}),
      };
    }
    return b;
  });
  return changed ? next : [...blocks];
}

/**
 * Pure immutable reducer appending answer text delta while automatically closing running reasoning steps.
 */
export function appendTextDeltaToBlocks(
  blocks: readonly MessageBlock[],
  deltaText: string
): { blocks: MessageBlock[]; appendedText: string } {
  const cleaned = stripThinkTags(deltaText);
  if (!cleaned) {
    return { blocks: [...blocks], appendedText: '' };
  }

  const last = blocks[blocks.length - 1];
  if (last && last.type === 'text') {
    const next = [...blocks];
    next[next.length - 1] = {
      ...last,
      content: ((last as TextBlock).content || '') + cleaned,
    };
    return { blocks: next, appendedText: cleaned };
  }

  // Ignore leading pure whitespace after </think> to avoid splitting reasoning steps prematurely.
  if (!cleaned.trim()) {
    return { blocks: [...blocks], appendedText: '' };
  }

  const next = markRunningStepsDoneInBlocks(blocks);
  next.push({
    type: 'text',
    content: cleaned.replace(/^\s+/, ''),
  });

  return { blocks: next, appendedText: cleaned };
}
