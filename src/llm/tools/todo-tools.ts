import { resolveAgentRuntimePorts, type AgentRuntimePorts } from '../ports';
import type { AgentToolDefinition, ToolContext, ToolExecutionEnvelope } from './types';

export function buildTodoTools(
  ctx: ToolContext,
  portsOverrides?: Partial<AgentRuntimePorts>
): AgentToolDefinition[] {
  const { sessionId: sid } = ctx;
  const { sessions } = resolveAgentRuntimePorts(portsOverrides);

  return [
    {
      name: 'manage_todos',
      domain: 'plan',
      requiresApproval: false,
      description:
        "Creates or updates the interactive To-Do task checklist for the current chat session. Pass `todos` (or `tasks`) as a list of `{id, task, status}` where status is 'pending', 'in_progress', or 'completed'.",
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['set', 'add', 'update', 'clear'],
            description: "Action to perform ('set', 'add', 'update', 'clear'). Default is 'set'.",
          },
          todos: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                task: { type: 'string' },
                title: { type: 'string' },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'completed'],
                },
              },
            },
            description:
              "List of task objects with `task` (or `title`) and `status` ('pending', 'in_progress', 'completed').",
          },
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                task: { type: 'string' },
                title: { type: 'string' },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'completed'],
                },
              },
            },
            description: 'Alias list of task objects when `todos` is omitted.',
          },
        },
      },
      execute: async ({ action, todos, tasks }) => {
        const act = String(action || 'set')
          .trim()
          .toLowerCase();
        const rawList = Array.isArray(todos) ? todos : Array.isArray(tasks) ? tasks : [];
        const extractText = (t: any, idx: number) =>
          typeof t === 'string'
            ? t.trim()
            : String(
                t?.task ||
                  t?.title ||
                  t?.content ||
                  t?.name ||
                  t?.description ||
                  `Langkah ${idx + 1}`
              ).trim();

        let existing: any[] = [];
        if (sid !== 'ephemeral') {
          const session = await sessions.getSession(sid);
          if (session && Array.isArray(session.todos)) {
            existing = [...session.todos];
          }
        }

        if (act === 'clear') {
          existing = [];
        } else if (act === 'set' || existing.length === 0) {
          existing = rawList.map((t, idx) => {
            const label = extractText(t, idx);
            return {
              id: String(t?.id || `${idx + 1}`),
              task: label,
              title: label,
              status: t?.status || 'pending',
            };
          });
        } else if (act === 'add') {
          rawList.forEach((t, idx) => {
            const label = extractText(t, existing.length + idx);
            existing.push({
              id: String(t?.id || `${existing.length + 1}`),
              task: label,
              title: label,
              status: t?.status || 'pending',
            });
          });
        } else if (act === 'update') {
          rawList.forEach((upd, idx) => {
            const targetId = String(upd?.id || '').trim();
            const targetText = extractText(upd, idx).toLowerCase();
            const newStatus = String(upd?.status || 'completed').trim();
            let matched = false;
            for (const item of existing) {
              const itemText = String(item.task || item.title || '').toLowerCase();
              if (
                (targetId && String(item.id) === targetId) ||
                (targetText && itemText.includes(targetText))
              ) {
                item.status = newStatus;
                matched = true;
              }
            }
            if (!matched) {
              const label = extractText(upd, existing.length);
              existing.push({
                id: targetId || `${existing.length + 1}`,
                task: label,
                title: label,
                status: newStatus,
              });
            }
          });
        }

        if (sid !== 'ephemeral') {
          await sessions.updateTodos(sid, existing);
        }

        const envelope: ToolExecutionEnvelope = {
          __envelope: true,
          llmText: JSON.stringify({
            action: act,
            count: existing.length,
            todos: existing,
          }),
          compactedOutput: {
            type: 'todo_list',
            action: act,
            todos: existing,
          },
          statePatch: {
            todos: existing,
          },
        };
        return envelope;
      },
    },
  ];
}
