import { AIMessage, AIMessageChunk } from '@langchain/core/messages';
import type { Interrupt } from '@langchain/langgraph';
import { generateShortId } from '../../shared';
import type { AgentEvent } from '../types';

/**
 * Extracts text and model-native reasoning/thinking fragments from a streamed AI message chunk.
 */
export function extractChunkParts(msg: AIMessageChunk | AIMessage): {
  text: string;
  thinking: string[];
} {
  const thinking: string[] = [];
  const kw = (msg.additional_kwargs || {}) as Record<string, unknown>;
  for (const field of [kw.reasoning_content, kw.reasoning]) {
    if (typeof field === 'string' && field) thinking.push(field.replace(/<\/?think>/gi, ''));
  }
  if (typeof msg.content === 'string') return { text: msg.content, thinking };
  let text = '';
  if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (typeof part === 'string') text += part;
      else if (part && typeof part === 'object') {
        const b = part as Record<string, unknown>;
        if (b.type === 'text' && typeof b.text === 'string') text += b.text;
        else if (b.type === 'thinking' && typeof b.thinking === 'string') {
          thinking.push(b.thinking.replace(/<\/?think>/gi, ''));
        }
      }
    }
  }
  return { text, thinking };
}

/**
 * Stateful streaming splitter separating `<think>...</think>` reasoning spans from answer deltas,
 * buffering partial opening/closing `<` tag prefixes across chunk boundaries.
 */
export function createThinkSplitter() {
  let inThink = false;
  let pending = '';

  const drain = (input: string, final: boolean) => {
    const thoughts: string[] = [];
    const answers: string[] = [];
    let buf = pending + input;
    pending = '';

    while (buf.length > 0) {
      const tag = inThink ? '</think>' : '<think>';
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
          buf.length - lastLt < 8 &&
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

/**
 * Converts a LangGraph HITL `Interrupt` object into an `approval_required` SSE event.
 */
export function toApprovalRequiredEvent(intr: Interrupt): AgentEvent {
  const raw = (intr.value || {}) as Record<string, unknown>;
  const toolCallId =
    typeof raw.tool_call_id === 'string'
      ? raw.tool_call_id
      : typeof raw.toolCallId === 'string'
        ? raw.toolCallId
        : undefined;
  return {
    step: 'approval_required',
    approval_id: String(intr.id || toolCallId || generateShortId('apr')),
    tool: String(raw.name || raw.tool || 'tool'),
    input: (raw.args || raw.input || {}) as Record<string, unknown>,
    ...(toolCallId ? { id: toolCallId } : {}),
  };
}

/**
 * Sums token usage across non-interrupt LangGraph `updates` node payloads.
 */
export function extractUpdateTokens(updates: Record<string, unknown>): {
  promptTokens: number;
  completionTokens: number;
} {
  let promptTokens = 0;
  let completionTokens = 0;
  for (const [nodeName, nodePayload] of Object.entries(updates)) {
    if (nodeName === '__interrupt__' || !nodePayload || typeof nodePayload !== 'object') {
      continue;
    }
    const msgs = Array.isArray((nodePayload as { messages?: unknown[] }).messages)
      ? ((nodePayload as { messages: unknown[] }).messages ?? [])
      : [];
    for (const m of msgs) {
      if (AIMessage.isInstance(m) && m.usage_metadata) {
        promptTokens += m.usage_metadata.input_tokens || 0;
        completionTokens += m.usage_metadata.output_tokens || 0;
      }
    }
  }
  return { promptTokens, completionTokens };
}

const INTERNAL_SILENT_NODE_PATTERNS = ['Summarization'] as const;

/**
 * Returns true when a LangGraph message chunk originates from an internal middleware node
 * (such as LangChain's summarizationMiddleware) whose output should not stream to the user.
 */
export function isInternalMiddlewareNode(meta?: Record<string, unknown>): boolean {
  const node = meta?.langgraph_node;
  return (
    typeof node === 'string' &&
    INTERNAL_SILENT_NODE_PATTERNS.some((pattern) => node.includes(pattern))
  );
}
