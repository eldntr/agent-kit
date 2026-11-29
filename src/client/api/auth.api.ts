import type { ApiKeyItem, UserMemoryItem, UserProfile } from '../../shared';
import { requestJson } from './http';

export const authApi = {
  login: (username: string, password: string) =>
    requestJson<{ success: boolean; user: UserProfile; message?: string }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      }
    ),

  register: (payload: {
    username: string;
    password: string;
    name?: string;
    email?: string;
  }) =>
    requestJson<{ success: boolean; user: UserProfile; message?: string }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  logout: () =>
    requestJson<{ success: boolean }>('/auth/logout', {
      method: 'POST',
    }),

  getMe: (signal?: AbortSignal) =>
    requestJson<{
      success: boolean;
      user: UserProfile;
      authenticated?: boolean;
      auth_method?: string;
    }>('/auth/me', { signal }),

  listApiKeys: (signal?: AbortSignal) =>
    requestJson<{ success: boolean; api_keys: ApiKeyItem[]; total: number }>(
      '/auth/api-keys',
      { signal }
    ),

  createApiKey: (name: string) =>
    requestJson<{ success: boolean; api_key: ApiKeyItem; key: string }>(
      '/auth/api-keys',
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      }
    ),

  revokeApiKey: (keyId: string) =>
    requestJson<{ success: boolean }>(
      `/auth/api-keys/${encodeURIComponent(keyId)}`,
      { method: 'DELETE' }
    ),

  listUserMemories: (signal?: AbortSignal) =>
    requestJson<{ success: boolean; memories: UserMemoryItem[] }>('/memory', {
      signal,
    }),

  saveUserMemory: (payload: {
    content: string;
    category?: string;
    tags?: string[];
  }) =>
    requestJson<{ success: boolean; memory: UserMemoryItem }>('/memory', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteUserMemory: (memoryId: string) =>
    requestJson<{ success: boolean }>(
      `/memory?id=${encodeURIComponent(memoryId)}`,
      { method: 'DELETE' }
    ),
};
