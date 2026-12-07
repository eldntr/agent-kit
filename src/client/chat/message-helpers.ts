import type { Interrupt, Message } from '@langchain/langgraph-sdk';
import type {
  ArtifactRef,
  BackendRawMessage,
  MessageUsage,
  PendingToolApproval,
  TodoItem,
} from '../../shared';

export interface ActiveTurnMeta {
  todos: TodoItem[];
  artifacts: ArtifactRef[];
  usage?: MessageUsage;
  statusText?: string;
}

export function extractMessageText(content: Message['content'] | undefined): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => (typeof part === 'object' && part && part.type === 'text' ? part.text : ''))
    .join('');
}

export function findPrecedingUserPrompt(messages: Message[], index: number): string | undefined {
  for (let i = index - 1; i >= 0; i--) {
    if (messages[i]?.type === 'human') {
      const txt = extractMessageText(messages[i].content).trim();
      if (txt) return txt;
    }
  }
  return undefined;
}

/**
 * Converts stored MongoDB messages and unresolved checkpointer interrupts into native
 * `@langchain/langgraph-sdk` `{ messages, __interrupt__ }` state for `useStream`.
 */
export function toLangGraphInitialValues(
  rawMessages: BackendRawMessage[] = [],
  pendingApprovals: PendingToolApproval[] = []
): { messages: Message[]; __interrupt__: Interrupt<PendingToolApproval>[] } {
  const messages: Message[] = [];

  for (const m of rawMessages) {
    if (m.role === 'user') {
      messages.push({ id: m.id, type: 'human', content: m.content });
      continue;
    }
    if (m.role !== 'assistant') continue;

    const traces = m.tool_traces || [];
    const toolCalls = traces.map((t, idx) => ({
      id: t.id || `${m.id}_tc_${idx}`,
      name: t.tool,
      args: (t.input && typeof t.input === 'object' ? t.input : { input: t.input }) as Record<
        string,
        any
      >,
    }));

    messages.push({
      id: m.id,
      type: 'ai',
      content: m.content,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      ...(m.thoughts?.length
        ? { additional_kwargs: { reasoning_content: m.thoughts.join('\n\n') } }
        : {}),
      response_metadata: {
        ...(m.usage ? { usage: m.usage } : {}),
        ...(m.artifacts?.length ? { artifacts: m.artifacts } : {}),
        ...(m.todos?.length ? { todos: m.todos } : {}),
      },
    });

    traces.forEach((t, idx) => {
      if (t.output === undefined) return;
      const tcId = toolCalls[idx].id!;
      messages.push({
        id: `${m.id}_tool_${idx}`,
        type: 'tool',
        tool_call_id: tcId,
        name: t.tool,
        content: typeof t.output === 'string' ? t.output : JSON.stringify(t.output),
      });
    });
  }

  const activePending = pendingApprovals.filter((a) => a.status === 'pending');
  if (activePending.length > 0) {
    messages.push({
      id: `pending_${activePending[0].approval_id}`,
      type: 'ai',
      content: '',
      tool_calls: activePending.map((a, idx) => ({
        id: a.tool_call_id || `${a.approval_id}_tc_${idx}`,
        name: a.tool,
        args: (a.input && typeof a.input === 'object' ? a.input : { input: a.input }) as Record<
          string,
          any
        >,
      })),
    });
  }

  return {
    messages,
    __interrupt__: activePending.map((a) => ({ id: a.approval_id, value: a })),
  };
}
