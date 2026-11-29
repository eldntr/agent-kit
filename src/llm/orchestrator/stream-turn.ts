import type { AgentEvent } from '../types';
import type { BlockAccumulator } from './block-accumulator';
import { StreamTagParser } from './stream-parser';

export interface RawToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface StreamTurnResult {
  assistantText: string;
  rawToolCalls: RawToolCall[];
  promptTokens: number;
  completionTokens: number;
}

export async function* consumeLlmStreamTurn(params: {
  stream: AsyncIterable<any>;
  accumulator: BlockAccumulator;
  routeInitialSkillPlanToThought: boolean;
  signal?: AbortSignal;
}): AsyncGenerator<AgentEvent, StreamTurnResult, unknown> {
  const { stream, accumulator, routeInitialSkillPlanToThought, signal } = params;
  const parser = new StreamTagParser();
  let assistantText = '';
  let promptTokens = 0;
  let completionTokens = 0;
  const toolCallsMap = new Map<number, RawToolCall>();

  for await (const chunk of stream) {
    if (signal?.aborted) break;

    if (chunk.usage) {
      promptTokens += chunk.usage.prompt_tokens || 0;
      completionTokens += chunk.usage.completion_tokens || 0;
    }

    const delta = chunk.choices?.[0]?.delta as any;
    if (!delta) continue;

    const reasoning = delta.reasoning_content || delta.reasoning;
    if (reasoning) {
      const cleanR = String(reasoning).replace(/<\/?think>/gi, '');
      if (cleanR) {
        accumulator.appendThought(cleanR);
        yield { step: 'thought', content: cleanR };
      }
    }

    const rawContent: string = delta.content || '';
    if (rawContent) {
      assistantText += rawContent;
      const parsed = parser.feed(rawContent, routeInitialSkillPlanToThought);

      for (const th of parsed.thoughts) {
        accumulator.appendThought(th);
        yield { step: 'thought', content: th };
      }
      for (const ans of parsed.answers) {
        accumulator.appendTextBlock(ans);
        yield { step: 'answer', delta: ans };
      }
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index ?? 0;
        const existing = toolCallsMap.get(idx) || {
          id: tc.id || `call_${idx}_${Date.now()}`,
          name: '',
          arguments: '',
        };
        if (tc.id) existing.id = tc.id;
        if (tc.function?.name) existing.name += tc.function.name;
        if (tc.function?.arguments) {
          existing.arguments += tc.function.arguments;
        }
        toolCallsMap.set(idx, existing);
      }
    }
  }

  if (!signal?.aborted) {
    const flushed = parser.flush(routeInitialSkillPlanToThought);
    for (const th of flushed.thoughts) {
      accumulator.appendThought(th);
      yield { step: 'thought', content: th };
    }
    for (const ans of flushed.answers) {
      accumulator.appendTextBlock(ans);
      yield { step: 'answer', delta: ans };
    }
  }

  const rawToolCalls = [...toolCallsMap.values()].filter((tc) => tc.name);
  return {
    assistantText,
    rawToolCalls,
    promptTokens,
    completionTokens,
  };
}
