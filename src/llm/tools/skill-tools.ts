import { SkillsRepository } from '../../system/db/catalog-repo';
import type { AgentToolDefinition, ToolContext } from './types';

export function buildSkillTools(ctx: ToolContext): AgentToolDefinition[] {
  return [
    {
      name: 'activate_skill',
      domain: 'plan',
      requiresApproval: false,
      description:
        "Loads specialized step-by-step SOP instructions for a domain skill from MongoDB (e.g. 'signal_analysis' or any custom skill owned by the user).",
      parameters: {
        type: 'object',
        properties: {
          skill_name: {
            type: 'string',
            description: 'Name of the skill to load.',
          },
        },
        required: ['skill_name'],
      },
      execute: async ({ skill_name }) => {
        const clean = String(skill_name || '')
          .trim()
          .toLowerCase();
        const skill = await SkillsRepository.getSkill(clean, ctx.userId);
        if (skill) {
          return JSON.stringify({
            type: 'skill_loaded',
            skill: skill.name,
            title: skill.title,
            owner: skill.user_id,
            instructions: skill.content,
          });
        }
        const allSkills = await SkillsRepository.listSkills(ctx.userId);
        const available = allSkills.map((s) => s.name);
        return JSON.stringify({
          type: 'skill_error',
          error: `Skill '${skill_name}' not found. Available skills: ${available.join(', ')}`,
        });
      },
    },
  ];
}
