import type { AgentToolDefinition, BuildSessionToolsOptions, ToolContext } from './types';

export function buildSubagentTools(
  ctx: ToolContext,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  if (ctx.depth !== 0) {
    return [];
  }

  return [
    {
      name: 'delegate_subagent',
      domain: 'delegate',
      requiresApproval: false,
      description:
        'Delegates an independent research or verification sub-task to a bounded child agent worker and returns its synthesized answer.',
      parameters: {
        type: 'object',
        properties: {
          task: {
            type: 'string',
            description: 'Self-contained task instruction for the child agent.',
          },
          context: {
            type: 'string',
            description: 'Optional background data or constraints.',
          },
          model: {
            type: 'string',
            description: 'Optional model ID override for this sub-task.',
          },
          skills: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional skills to activate for the child agent.',
          },
        },
        required: ['task'],
      },
      execute: async ({ task, context, model, skills }) => {
        if (!options?.runSubagent) {
          return JSON.stringify({
            error: 'Sub-agent delegation is only available during active agent runs.',
          });
        }
        const cleanTask = String(task || '').trim();
        if (!cleanTask) {
          return JSON.stringify({ error: 'Sub-agent task prompt is required.' });
        }
        try {
          const result = await options.runSubagent({
            task: cleanTask,
            context: typeof context === 'string' ? context : undefined,
            model: typeof model === 'string' ? model.trim() : options.model,
            skills: Array.isArray(skills) ? skills.map(String) : undefined,
          });
          return JSON.stringify({
            subagent_answer: result.answer,
            model: result.model,
            ...(result.usage ? { usage: result.usage } : {}),
          });
        } catch (err: unknown) {
          return JSON.stringify({
            error: `Sub-agent failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      },
    },
  ];
}
