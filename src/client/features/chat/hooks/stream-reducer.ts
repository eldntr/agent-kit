import type {
  BackendRawMessage,
  ChatMessage,
  ChatSession,
  MessageBlock,
  MessageUsage,
  PendingToolApproval,
  ReasoningStepBlock,
  TodoItem,
  ToolTraceItem,
} from '../../../../shared';

function makeBlockId(prefix: string, index: number): string {
  return `${prefix}-${Date.now()}-${index}`;
}

export function mapBackendMessages(
  rawMessages: BackendRawMessage[] = []
): ChatMessage[] {
  return rawMessages.map((m) => {
    const mappedTools: ToolTraceItem[] = (m.tool_traces || []).map((t) => ({
      id: t.id,
      tool: t.tool,
      input: t.input,
      output: t.output,
      status: 'done',
    }));
    const mappedTodos: TodoItem[] = m.todos || [];
    const thoughtStr = Array.isArray(m.thoughts) ? m.thoughts.join('\n\n') : '';
    const rawBlocks =
      Array.isArray(m.blocks) && m.blocks.length > 0 ? m.blocks : null;

    const blocks: MessageBlock[] = [];

    if (rawBlocks && m.role === 'assistant') {
      let attachedInitialThought = false;
      for (const b of rawBlocks) {
        if (b.type === 'reasoning_step') {
          blocks.push({
            ...b,
            tools: Array.isArray(b.tools)
              ? b.tools.map((t) => ({ ...t, status: 'done' as const }))
              : [],
            status: 'done',
          });
          attachedInitialThought = true;
        } else if (b.type === 'tool') {
          const last = blocks[blocks.length - 1];
          const toolItem: ToolTraceItem = {
            id: b.id,
            tool: b.tool,
            input: b.input,
            output: b.output,
            status: 'done',
          };
          if (last && last.type === 'reasoning_step') {
            blocks[blocks.length - 1] = {
              ...last,
              tools: [...last.tools, toolItem],
            };
          } else {
            blocks.push({
              type: 'reasoning_step',
              id: `rstep-legacy-${blocks.length}`,
              thought: !attachedInitialThought ? thoughtStr : '',
              tools: [toolItem],
              status: 'done',
            });
            attachedInitialThought = true;
          }
        } else {
          blocks.push(b);
        }
      }
    } else if (m.role === 'assistant') {
      if (thoughtStr || mappedTools.length > 0) {
        const todoTool = mappedTools.find((t) => t.tool === 'manage_todos');
        const otherTools = mappedTools.filter((t) => t.tool !== 'manage_todos');
        if (todoTool) {
          blocks.push({
            type: 'reasoning_step',
            id: 'rstep-plan',
            thought: thoughtStr,
            tools: [todoTool],
            status: 'done',
          });
          if (mappedTodos.length > 0) {
            blocks.push({ type: 'todo' });
          }
        }
        if (otherTools.length > 0) {
          blocks.push({
            type: 'reasoning_step',
            id: 'rstep-tools',
            thought: todoTool ? '' : thoughtStr,
            tools: otherTools,
            status: 'done',
          });
        } else if (!todoTool && thoughtStr) {
          blocks.push({
            type: 'reasoning_step',
            id: 'rstep-thought',
            thought: thoughtStr,
            tools: [],
            status: 'done',
          });
        }
      }
      if (mappedTodos.length > 0 && !blocks.some((b) => b.type === 'todo')) {
        blocks.push({ type: 'todo' });
      }
      if (m.content) {
        blocks.push({ type: 'text', content: m.content });
      }
    }

    return {
      id: m.id,
      role: m.role,
      content: m.content,
      thought: thoughtStr,
      tools: mappedTools,
      todos: mappedTodos,
      blocks,
      ...(m.usage ? { usage: m.usage } : {}),
      isStreaming: false,
    };
  });
}

function updateAssistantMessage(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  updater: (msg: ChatMessage) => ChatMessage
): ChatSession[] {
  return sessions.map((session) => {
    if (session.id !== sessionId) return session;
    return {
      ...session,
      messages: session.messages.map((msg) =>
        msg.id === assistantId ? updater(msg) : msg
      ),
    };
  });
}

export function applySessionMeta(
  sessions: ChatSession[],
  sessionId: string,
  title?: string
): ChatSession[] {
  if (!title) return sessions;
  return sessions.map((s) => (s.id === sessionId ? { ...s, title } : s));
}

export function applyThoughtChunk(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  thoughtChunk: string
): ChatSession[] {
  const cleanThought = String(thoughtChunk || '').replace(/<\/?think>/gi, '');
  if (!cleanThought) return sessions;

  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const blocks = [...(msg.blocks || [])];
    const lastBlock = blocks[blocks.length - 1];

    if (lastBlock && lastBlock.type === 'reasoning_step') {
      blocks[blocks.length - 1] = {
        ...lastBlock,
        thought: (lastBlock.thought || '') + cleanThought,
        status: 'running',
      };
    } else {
      const nextStep: ReasoningStepBlock = {
        type: 'reasoning_step',
        id: makeBlockId('rstep', blocks.length),
        thought: cleanThought,
        tools: [],
        status: 'running',
      };
      blocks.push(nextStep);
    }

    return {
      ...msg,
      thought: (msg.thought || '') + cleanThought,
      blocks,
    };
  });
}

export function applyToolAction(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  toolName: string,
  toolInput: unknown
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const existingTools = msg.tools || [];
    const newToolItem: ToolTraceItem = {
      tool: toolName,
      input: toolInput,
      output: null,
      status: 'running',
    };

    const nextBlocks = [...(msg.blocks || [])];
    const lastIdx = nextBlocks.length - 1;
    const lastBlock = lastIdx >= 0 ? nextBlocks[lastIdx] : undefined;

    if (lastBlock && lastBlock.type === 'reasoning_step') {
      nextBlocks[lastIdx] = {
        ...lastBlock,
        tools: [...(lastBlock.tools || []), newToolItem],
        status: 'running',
      };
    } else {
      nextBlocks.push({
        type: 'reasoning_step',
        id: makeBlockId('rstep', nextBlocks.length),
        thought: '',
        tools: [newToolItem],
        status: 'running',
      });
    }

    if (
      toolName === 'manage_todos' &&
      !nextBlocks.some((b) => b.type === 'todo')
    ) {
      nextBlocks.push({ type: 'todo' });
    }

    let nextTodos = msg.todos || [];
    if (toolName !== 'manage_todos' && nextTodos.length > 0) {
      nextTodos = nextTodos.map((t) => ({ ...t }));
      const runningIdx = nextTodos.findIndex((t) => t.status === 'in_progress');
      if (runningIdx !== -1) {
        nextTodos[runningIdx].status = 'completed';
      }
      const pendingIdx = nextTodos.findIndex(
        (t) => !t.status || t.status === 'pending'
      );
      if (pendingIdx !== -1) {
        nextTodos[pendingIdx].status = 'in_progress';
      }
    }

    return {
      ...msg,
      tools: [...existingTools, newToolItem],
      blocks: nextBlocks,
      todos: nextTodos,
    };
  });
}

export function applyToolObservation(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  output: unknown
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const tools = [...(msg.tools || [])];
    if (tools.length > 0) {
      const lastIdx = tools.length - 1;
      tools[lastIdx] = { ...tools[lastIdx], output, status: 'done' };
    }

    const blocks = [...(msg.blocks || [])];
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i];
      if (block.type !== 'reasoning_step') continue;

      const stepTools = [...(block.tools || [])];
      let updated = false;
      for (let j = stepTools.length - 1; j >= 0; j--) {
        if (stepTools[j].status === 'running') {
          stepTools[j] = { ...stepTools[j], output, status: 'done' };
          updated = true;
          break;
        }
      }
      if (updated) {
        const allDone = stepTools.every((t) => t.status === 'done');
        blocks[i] = {
          ...block,
          tools: stepTools,
          status: allDone ? 'done' : 'running',
        };
        break;
      }
    }

    return { ...msg, tools, blocks };
  });
}

export function applyTodoUpdate(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  todosList: TodoItem[]
): ChatSession[] {
  return sessions.map((session) => {
    if (session.id !== sessionId) return session;
    return {
      ...session,
      todos: todosList,
      messages: session.messages.map((msg) => {
        if (msg.id !== assistantId) return msg;
        const nextBlocks = [...(msg.blocks || [])];
        if (!nextBlocks.some((b) => b.type === 'todo')) {
          nextBlocks.push({ type: 'todo' });
        }
        return { ...msg, todos: todosList, blocks: nextBlocks };
      }),
    };
  });
}

export function applyMemoryUpdate(
  sessions: ChatSession[],
  sessionId: string,
  memoryList: string[]
): ChatSession[] {
  return sessions.map((s) =>
    s.id === sessionId ? { ...s, memory: memoryList } : s
  );
}

export function applyStatusUpdate(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  statusText: string
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => ({
    ...msg,
    statusText: statusText || undefined,
  }));
}

export function applyApprovalRequired(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  approval: PendingToolApproval
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const existing = msg.approvals || [];
    if (existing.some((a) => a.approval_id === approval.approval_id)) {
      return msg;
    }
    return {
      ...msg,
      approvals: [...existing, approval],
    };
  });
}

export function applyApprovalResolved(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  approvalId: string,
  approved: boolean,
  note?: string
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => ({
    ...msg,
    approvals: (msg.approvals || []).map((a) =>
      a.approval_id === approvalId
        ? {
            ...a,
            status: approved ? 'approved' : 'rejected',
            ...(note ? { note } : {}),
          }
        : a
    ),
  }));
}

export function applyUsageUpdate(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  usage: MessageUsage
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => ({
    ...msg,
    usage,
  }));
}

export function applyAnswerDelta(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  deltaText: string
): ChatSession[] {
  const cleanDelta = String(deltaText || '').replace(/<\/?think>/gi, '');
  if (!cleanDelta) return sessions;

  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const prevBlocks = msg.blocks || [];
    const lastBlock = prevBlocks[prevBlocks.length - 1];
    if ((!lastBlock || lastBlock.type !== 'text') && !cleanDelta.trim()) {
      return msg;
    }

    const blocks: MessageBlock[] = prevBlocks.map((b) =>
      b.type === 'reasoning_step' && b.status === 'running'
        ? { ...b, status: 'done' }
        : b
    );

    const last = blocks[blocks.length - 1];
    if (last && last.type === 'text') {
      blocks[blocks.length - 1] = {
        ...last,
        content: (last.content || '') + cleanDelta,
      };
    } else {
      blocks.push({ type: 'text', content: cleanDelta.replace(/^\s+/, '') });
    }

    return {
      ...msg,
      content: (msg.content || '') + cleanDelta,
      blocks,
    };
  });
}

export function applyStreamError(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  errorText: string
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const errBlock = `\n\n**Error:** ${errorText}`;
    const blocks: MessageBlock[] = [
      ...(msg.blocks || []).map((b) =>
        b.type === 'reasoning_step' && b.status === 'running'
          ? { ...b, status: 'done' as const }
          : b
      ),
      { type: 'text', content: errBlock },
    ];
    return {
      ...msg,
      content: (msg.content || '') + errBlock,
      blocks,
      statusText: undefined,
      isStreaming: false,
    };
  });
}

export function applyStreamFinish(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const completedTodos = Array.isArray(msg.todos)
      ? msg.todos.map((t) => ({ ...t, status: 'completed' as const }))
      : [];
    const settledBlocks: MessageBlock[] = (msg.blocks || []).map((b) =>
      b.type === 'reasoning_step' && b.status === 'running'
        ? {
            ...b,
            status: 'done' as const,
            tools: b.tools.map((t) => ({ ...t, status: 'done' as const })),
          }
        : b
    );
    return {
      ...msg,
      todos: completedTodos,
      blocks: settledBlocks,
      statusText: undefined,
      isStreaming: false,
    };
  });
}
