import type OpenAI from 'openai';

export interface CompactableMessage {
  role: string;
  content: string;
}

/**
 * Estimates approximate token count using a 4-chars-per-token heuristic.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function estimateMessagesTokens(
  messages: ReadonlyArray<{ role: string; content: unknown }>
): number {
  let total = 0;
  for (const m of messages) {
    total += 6;
    if (typeof m.content === 'string') {
      total += estimateTextTokens(m.content);
    } else if (Array.isArray(m.content)) {
      total += estimateTextTokens(JSON.stringify(m.content));
    }
  }
  return total;
}

function deterministicSummaryFallback(older: ReadonlyArray<CompactableMessage>): string {
  return older
    .map((m) => {
      const compact = m.content.replace(/\s+/g, ' ').trim().slice(0, 240);
      return `- [${m.role}]: ${compact}`;
    })
    .join('\n')
    .slice(0, 2200);
}

/**
 * Summarizes older conversation turns when context size exceeds 75% of maxContextTokens.
 */
export async function compactConversationHistory(params: {
  client?: OpenAI;
  summarize?: (promptMessages: Array<{ role: string; content: string }>) => Promise<string>;
  model?: string;
  history: ReadonlyArray<CompactableMessage>;
  maxContextTokens: number;
  keepRecentMessages: number;
  signal?: AbortSignal;
}): Promise<{
  compacted: boolean;
  history: CompactableMessage[];
  tokensBefore: number;
  tokensAfter: number;
  summary?: string;
}> {
  const tokensBefore = estimateMessagesTokens(params.history);
  const triggerThreshold = Math.floor(params.maxContextTokens * 0.75);

  if (tokensBefore <= triggerThreshold || params.history.length <= params.keepRecentMessages) {
    return {
      compacted: false,
      history: [...params.history],
      tokensBefore,
      tokensAfter: tokensBefore,
    };
  }

  const splitIdx = params.history.length - params.keepRecentMessages;
  const older = params.history.slice(0, splitIdx);
  const recent = params.history.slice(splitIdx);

  let summaryText = '';
  if (!params.signal?.aborted) {
    const transcript = older
      .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 1200)}`)
      .join('\n\n')
      .slice(0, 14000);
    const promptMsgs = [
      {
        role: 'system',
        content:
          'Summarize this earlier conversation concisely. Preserve exact file names, numeric values, user preferences, tool findings, and open questions/decisions. Reply only with bullet points.',
      },
      { role: 'user', content: transcript },
    ];

    try {
      if (params.summarize) {
        summaryText = (await params.summarize(promptMsgs)).trim();
      } else if (params.client && params.model) {
        const res = await params.client.chat.completions.create(
          {
            model: params.model,
            messages: promptMsgs as OpenAI.Chat.Completions.ChatCompletionMessageParam[],
            temperature: 0.1,
            max_tokens: 700,
          },
          params.signal ? { signal: params.signal } : undefined
        );
        summaryText = (res.choices?.[0]?.message?.content || '').trim();
      }
    } catch {
      summaryText = '';
    }
  }

  if (!summaryText) {
    summaryText = deterministicSummaryFallback(older);
  }

  const compactedHistory: CompactableMessage[] = [
    {
      role: 'system',
      content: `[AUTO-COMPACTED CONVERSATION SUMMARY (${older.length} earlier messages condensed)]\n${summaryText}`,
    },
    ...recent,
  ];

  return {
    compacted: true,
    history: compactedHistory,
    tokensBefore,
    tokensAfter: estimateMessagesTokens(compactedHistory),
    summary: summaryText,
  };
}
