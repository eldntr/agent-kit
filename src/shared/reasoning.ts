const REASONING_KWARG_KEYS = ['reasoning_content', 'reasoning'] as const;
const THINK_OPEN_TAG = '<think>';
const THINK_CLOSE_TAG = '</think>';
const THINK_BLOCK_RE = /<think>([\s\S]*?)<\/think>/gi;
const THINK_TAG_STRIP_RE = /<\/?think>/gi;

/**
 * Strips `<think>` / `</think>` wrapper tags from a reasoning fragment.
 */
export function stripThinkTags(text: string): string {
  return text.replace(THINK_TAG_STRIP_RE, '');
}

/**
 * Extracts reasoning strings from provider `additional_kwargs` (`reasoning_content` / `reasoning`),
 * returning on the first matching non-empty key to avoid proxy/adapter duplication.
 */
export function extractReasoningFromKwargs(additionalKwargs?: Record<string, unknown>): string[] {
  if (!additionalKwargs) return [];
  for (const key of REASONING_KWARG_KEYS) {
    const val = additionalKwargs[key];
    if (typeof val === 'string' && val) {
      const stripped = stripThinkTags(val);
      if (stripped) return [stripped];
    }
  }
  return [];
}

function extractBlockReasoning(block: Record<string, unknown>): string[] {
  // 1. Anthropic / Gemini standard thinking block
  if (block.type === 'thinking' && typeof block.thinking === 'string') {
    return [block.thinking];
  }
  // 2. Gemini thought-flagged text block
  if (block.type === 'text' && block.thought === true && typeof block.text === 'string') {
    return [block.text];
  }
  // 3. LangChain v1 / OpenAI Responses reasoning block
  if (block.type === 'reasoning') {
    if (typeof block.reasoning === 'string') return [block.reasoning];
    if (typeof block.text === 'string') return [block.text];
    if (Array.isArray(block.summary)) {
      return block.summary
        .filter((s): s is { text: string } =>
          Boolean(s && typeof s === 'object' && typeof (s as { text?: unknown }).text === 'string')
        )
        .map((s) => s.text);
    }
  }
  return [];
}

/**
 * Extracts normalized reasoning fragments from structured message content blocks
 * (Anthropic `thinking`, LangChain v1 / OpenAI `reasoning`, Gemini `thought: true`).
 */
export function extractReasoningFromContentBlocks(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content
    .flatMap((part) =>
      part && typeof part === 'object' ? extractBlockReasoning(part as Record<string, unknown>) : []
    )
    .map(stripThinkTags)
    .filter(Boolean);
}

/**
 * Extracts normalized reasoning fragments with strict priority deduplication:
 * prefers structured `content` blocks first, falling back to `additional_kwargs` only when absent.
 */
export function extractReasoningParts(
  content: unknown,
  additionalKwargs?: Record<string, unknown>
): string[] {
  const fromBlocks = extractReasoningFromContentBlocks(content);
  if (fromBlocks.length > 0) return fromBlocks;
  return extractReasoningFromKwargs(additionalKwargs);
}

/**
 * Splits a complete string containing `<think>...</think>` blocks (closed or trailing unclosed)
 * into `{ thought, answer }` for batch/UI rendering.
 */
export function splitThinkBlocks(raw: string): { thought: string; answer: string } {
  if (!raw) return { thought: '', answer: '' };
  const thoughts: string[] = [];
  let answer = raw.replace(THINK_BLOCK_RE, (_m, inner: string) => {
    if (inner.trim()) thoughts.push(inner.trim());
    return '';
  });
  const unclosedIdx = answer.toLowerCase().indexOf(THINK_OPEN_TAG);
  if (unclosedIdx !== -1) {
    thoughts.push(answer.slice(unclosedIdx + THINK_OPEN_TAG.length).trim());
    answer = answer.slice(0, unclosedIdx);
  }
  return { thought: thoughts.join('\n\n'), answer: answer.trimStart() };
}

/**
 * Stateful streaming splitter separating `<think>...</think>` reasoning spans from answer deltas,
 * buffering partial opening/closing `<` tag prefixes across chunk boundaries.
 */
export function createThinkStreamSplitter() {
  let inThink = false;
  let pending = '';

  const drain = (input: string, final: boolean) => {
    const thoughts: string[] = [];
    const answers: string[] = [];
    let buf = pending + input;
    pending = '';

    while (buf.length > 0) {
      const tag = inThink ? THINK_CLOSE_TAG : THINK_OPEN_TAG;
      const idx = buf.toLowerCase().indexOf(tag);
      if (idx !== -1) {
        const chunk = buf.slice(0, idx);
        if (chunk) (inThink ? thoughts : answers).push(chunk);
        inThink = !inThink;
        buf = buf.slice(idx + tag.length);
        continue;
      }
      if (!final) {
        const lastLt = buf.lastIndexOf('<');
        if (
          lastLt !== -1 &&
          buf.length - lastLt < tag.length &&
          tag.startsWith(buf.slice(lastLt).toLowerCase())
        ) {
          pending = buf.slice(lastLt);
          buf = buf.slice(0, lastLt);
        }
      }
      if (buf) (inThink ? thoughts : answers).push(buf);
      break;
    }

    return { thoughts, answers };
  };

  return {
    push: (text: string) => drain(text, false),
    flush: () => drain('', true),
  };
}
