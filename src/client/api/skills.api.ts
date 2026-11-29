import type { SkillItem, SkillsListResponse } from '../../shared';
import { requestJson } from './http';

export const skillsApi = {
  listSkills: (signal?: AbortSignal) =>
    requestJson<SkillsListResponse>('/skills', { signal }),

  createSkill: (payload: Partial<SkillItem>) =>
    requestJson<SkillItem>('/skills', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSkill: (skillId: string, payload: Partial<SkillItem>) =>
    requestJson<SkillItem>(`/skills/${encodeURIComponent(skillId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSkill: (skillId: string) =>
    requestJson<{ status: string; message?: string }>(
      `/skills/${encodeURIComponent(skillId)}`,
      {
        method: 'DELETE',
      }
    ),
};
