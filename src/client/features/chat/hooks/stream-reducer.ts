import {
  appendTextDeltaToBlocks,
  appendThoughtToBlocks,
  appendToolActionToBlocks,
  applyToolObservationToBlocks,
  markRunningStepsDoneInBlocks,
  type ArtifactRef,
  type BackendRawMessage,
  type ChatMessage,
  type ChatSession,
  type MessageBlock,
  type MessageUsage,
  type PendingToolApproval,
  type TodoItem,
  type ToolTraceItem,
} from '../../../../shared';

export function mapBackendMessages(rawMessages: BackendRawMessage[] = []): ChatMessage[] {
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
    const rawBlocks = Array.isArray(m.blocks) && m.blocks.length > 0 ? m.blocks : null;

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
      ...(Array.isArray(m.artifacts) && m.artifacts.length > 0 ? { artifacts: m.artifacts } : {}),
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
      messages: session.messages.map((msg) => (msg.id === assistantId ? updater(msg) : msg)),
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
  const { cleaned } = appendThoughtToBlocks([], thoughtChunk);
  if (!cleaned) return sessions;

  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const res = appendThoughtToBlocks(msg.blocks || [], thoughtChunk);
    return {
      ...msg,
      thought: (msg.thought || '') + res.cleaned,
      blocks: res.blocks,
    };
  });
}

export function applyToolAction(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  toolName: string,
  toolInput: unknown,
  toolId?: string
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const existingTools = msg.tools || [];
    const newToolItem: ToolTraceItem = {
      ...(toolId ? { id: toolId } : {}),
      tool: toolName,
      input: toolInput,
      output: null,
      status: 'running',
    };

    const nextBlocks = appendToolActionToBlocks(msg.blocks || [], newToolItem);

    let nextTodos = msg.todos || [];
    if (toolName !== 'manage_todos' && nextTodos.length > 0) {
      nextTodos = nextTodos.map((t) => ({ ...t }));
      const runningIdx = nextTodos.findIndex((t) => t.status === 'in_progress');
      if (runningIdx !== -1) {
        nextTodos[runningIdx].status = 'completed';
      }
      const pendingIdx = nextTodos.findIndex((t) => !t.status || t.status === 'pending');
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
  output: unknown,
  toolId?: string
): ChatSession[] {
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const tools = [...(msg.tools || [])];
    if (tools.length > 0) {
      let targetIdx = -1;
      if (toolId) {
        for (let i = tools.length - 1; i >= 0; i--) {
          if (tools[i].id === toolId) {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx === -1) {
        for (let i = tools.length - 1; i >= 0; i--) {
          if (tools[i].status === 'running') {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx === -1) {
        targetIdx = tools.length - 1;
      }
      tools[targetIdx] = { ...tools[targetIdx], output, status: 'done' };
    }

    const blocks = applyToolObservationToBlocks(msg.blocks || [], toolId, output, true);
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
  return sessions.map((s) => (s.id === sessionId ? { ...s, memory: memoryList } : s));
}

export function applyArtifactsUpdate(
  sessions: ChatSession[],
  sessionId: string,
  assistantId: string,
  incoming: ArtifactRef[]
): ChatSession[] {
  if (!Array.isArray(incoming) || incoming.length === 0) return sessions;
  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const existing = msg.artifacts || [];
    const seen = new Set(existing.map((a) => `${a.kind}:${a.url}`));
    const merged = [...existing];
    for (const ref of incoming) {
      const key = `${ref.kind}:${ref.url}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(ref);
      }
    }
    return {
      ...msg,
      artifacts: merged,
    };
  });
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
  const { appendedText } = appendTextDeltaToBlocks([], deltaText);
  if (!appendedText && !deltaText.trim()) return sessions;

  return updateAssistantMessage(sessions, sessionId, assistantId, (msg) => {
    const res = appendTextDeltaToBlocks(msg.blocks || [], deltaText);
    if (!res.appendedText) return msg;

    return {
      ...msg,
      content: (msg.content || '') + res.appendedText,
      blocks: res.blocks,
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
      ...markRunningStepsDoneInBlocks(msg.blocks || []),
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
    const settledBlocks = markRunningStepsDoneInBlocks(msg.blocks || [], true);
    return {
      ...msg,
      todos: completedTodos,
      blocks: settledBlocks,
      statusText: undefined,
      isStreaming: false,
    };
  });
}
