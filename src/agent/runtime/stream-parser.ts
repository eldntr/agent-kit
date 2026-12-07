import { AIMessage, AIMessageChunk } from '@langchain/core/messages';
import type { Interrupt } from '@langchain/langgraph';
import { createThinkStreamSplitter, extractReasoningParts, generateShortId } from '../../shared';
import type { AgentEvent } from '../types';

export interface ParsedStreamStep {
  readonly events: readonly AgentEvent[];
  readonly thoughts: readonly string[];
  readonly answers: readonly string[];
  readonly approvalEvents: readonly AgentEvent[];
  readonly promptTokens: number;
  readonly completionTokens: number;
}

const EMPTY_EVENTS: readonly AgentEvent[] = Object.freeze([]);
const EMPTY_STRINGS: readonly string[] = Object.freeze([]);

const EMPTY_PARSED_STEP: ParsedStreamStep = Object.freeze({
  events: EMPTY_EVENTS,
  thoughts: EMPTY_STRINGS,
  answers: EMPTY_STRINGS,
  approvalEvents: EMPTY_EVENTS,
  promptTokens: 0,
  completionTokens: 0,
});

function isSilentInternalChunk(meta?: Record<string, unknown>): boolean {
  if (!meta) return false;
  if (Array.isArray(meta.tags) && meta.tags.includes('langsmith:nostream')) {
    return true;
  }
  return typeof meta.langgraph_node === 'string' && meta.langgraph_node.includes('Summarization');
}

function extractAnswerText(msg: AIMessageChunk | AIMessage): string {
  if (
    Array.isArray(msg.content) &&
    msg.content.some((part) =>
      Boolean(
        part && typeof part === 'object' && (part as Record<string, unknown>).thought === true
      )
    )
  ) {
    return msg.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const b = part as Record<string, unknown>;
          if (b.type === 'text' && b.thought !== true && typeof b.text === 'string') {
            return b.text;
          }
        }
        return '';
      })
      .join('');
  }
  return msg.text;
}

function extractChunkParts(msg: AIMessageChunk | AIMessage): {
  text: string;
  thinking: string[];
} {
  const kw = msg.additional_kwargs as Record<string, unknown> | undefined;
  return {
    text: extractAnswerText(msg),
    thinking: extractReasoningParts(msg.content, kw),
  };
}

function toApprovalRequiredEvent(intr: Interrupt): AgentEvent {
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

function extractUpdateTokens(updates: Record<string, unknown>): {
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

function buildSplitEvents(
  split: { thoughts: string[]; answers: string[] },
  events: AgentEvent[],
  thoughts: string[],
  answers: string[]
): void {
  for (const th of split.thoughts) {
    thoughts.push(th);
    events.push({ step: 'thought', content: th });
  }
  for (const ans of split.answers) {
    answers.push(ans);
    events.push({ step: 'answer', delta: ans });
  }
}

export interface LangGraphStreamParserOptions {
  /** Whether to split inline `<think>...</think>` spans out of answer text (defaults to `true`). */
  parseThinkTags?: boolean;
}

/**
 * Unified stateful parser translating raw LangGraph `[mode, chunk]` stream entries into
 * normalized `AgentEvent` items, reasoning/answer text buffers, approval interrupts, and token usage.
 */
export function createLangGraphStreamParser(
  threadId: string,
  options?: LangGraphStreamParserOptions
) {
  const parseThinkTags = options?.parseThinkTags ?? true;
  const thinkSplitter = parseThinkTags ? createThinkStreamSplitter() : undefined;

  return {
    parseEntry(entry: unknown, modelCallCount: number): ParsedStreamStep {
      if (!Array.isArray(entry) || entry.length < 2) return EMPTY_PARSED_STEP;
      const [mode, chunk] = entry as [unknown, unknown];

      if (mode === 'messages' && Array.isArray(chunk)) {
        const [rawMsg, meta] = chunk as [unknown, Record<string, unknown> | undefined];
        if (!AIMessageChunk.isInstance(rawMsg) && !AIMessage.isInstance(rawMsg)) {
          return EMPTY_PARSED_STEP;
        }
        if (isSilentInternalChunk(meta)) {
          return EMPTY_PARSED_STEP;
        }

        const events: AgentEvent[] = [];
        const thoughts: string[] = [];
        const answers: string[] = [];

        const dict = rawMsg.toDict();
        const msgId = rawMsg.id || `ai_${threadId}_${modelCallCount}`;
        events.push({
          step: 'lg_message',
          lg_message: [{ ...dict.data, type: dict.type, id: msgId }, meta || {}],
        });

        const { text, thinking } = extractChunkParts(rawMsg);
        for (const th of thinking) {
          if (th) {
            thoughts.push(th);
            events.push({ step: 'thought', content: th });
          }
        }
        if (text) {
          if (thinkSplitter) {
            buildSplitEvents(thinkSplitter.push(text), events, thoughts, answers);
          } else {
            answers.push(text);
            events.push({ step: 'answer', delta: text });
          }
        }

        return {
          events,
          thoughts,
          answers,
          approvalEvents: EMPTY_EVENTS,
          promptTokens: 0,
          completionTokens: 0,
        };
      }

      if (mode === 'updates' && chunk && typeof chunk === 'object') {
        const updates = chunk as Record<string, unknown>;
        const approvalEvents = Array.isArray(updates.__interrupt__)
          ? (updates.__interrupt__ as Interrupt[]).map(toApprovalRequiredEvent)
          : EMPTY_EVENTS;
        const { promptTokens, completionTokens } = extractUpdateTokens(updates);
        return {
          events: EMPTY_EVENTS,
          thoughts: EMPTY_STRINGS,
          answers: EMPTY_STRINGS,
          approvalEvents,
          promptTokens,
          completionTokens,
        };
      }

      return EMPTY_PARSED_STEP;
    },

    flush(): {
      readonly events: readonly AgentEvent[];
      readonly thoughts: readonly string[];
      readonly answers: readonly string[];
    } {
      if (!thinkSplitter) {
        return { events: EMPTY_EVENTS, thoughts: EMPTY_STRINGS, answers: EMPTY_STRINGS };
      }
      const events: AgentEvent[] = [];
      const thoughts: string[] = [];
      const answers: string[] = [];
      buildSplitEvents(thinkSplitter.flush(), events, thoughts, answers);
      return { events, thoughts, answers };
    },
  };
}
