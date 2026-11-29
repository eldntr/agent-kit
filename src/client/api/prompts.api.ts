import { requestJson } from './http';

export const promptsApi = {
  getPrompt: (name = 'system_prompt', signal?: AbortSignal) =>
    requestJson<{ name: string; content: string }>(
      `/prompts?name=${encodeURIComponent(name)}`,
      { signal }
    ),

  savePrompt: (name: string, content: string) =>
    requestJson<{ success: boolean; name: string; message?: string }>('/prompts', {
      method: 'POST',
      body: JSON.stringify({ name, content }),
    }),
};
