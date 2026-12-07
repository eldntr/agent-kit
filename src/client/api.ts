import {
  buildStorageKey,
  DEFAULT_APP_BRANDING,
  normalizeStoragePrefix,
  type ApiKeyItem,
  type AutomationItem,
  type AutomationRunItem,
  type AutomationTriggerResult,
  type BackendRawMessage,
  type BackendSessionSummary,
  type McpCatalogResponse,
  type McpServerBase,
  type McpToolsStatusResponse,
  type McpVerifyResult,
  type ModelCatalogItem,
  type ModelsListResponse,
  type ModelVerifyResult,
  type PendingToolApproval,
  type SkillItem,
  type SkillsListResponse,
  type UserMemoryItem,
  type UserProfile,
} from '../shared';

export const API_BASE = '/api/v1';

let activeStoragePrefix = DEFAULT_APP_BRANDING.storagePrefix;

export function setStoragePrefix(prefix: string): void {
  activeStoragePrefix = normalizeStoragePrefix(prefix);
}

export function getUserIdStorageKey(prefix = activeStoragePrefix): string {
  return buildStorageKey(prefix, 'user_id');
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getActiveUserId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    return window.localStorage.getItem(getUserIdStorageKey()) || 'default';
  } catch {
    return 'default';
  }
}

export async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-User-ID': getActiveUserId(),
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    let message = `HTTP ${response.status}: ${response.statusText}`;
    try {
      const errBody = (await response.json()) as {
        error?: string;
        detail?: string;
        message?: string;
      };
      message = errBody.error || errBody.detail || errBody.message || message;
    } catch {
      // keep default HTTP status message
    }
    throw new ApiError(response.status, message);
  }

  return (await response.json()) as T;
}

const enc = (val: string) => encodeURIComponent(val);
const postJson = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  requestJson<T>(path, { method: 'POST', body: JSON.stringify(body), signal });
const putJson = <T>(path: string, body: unknown) =>
  requestJson<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const delJson = <T>(path: string) => requestJson<T>(path, { method: 'DELETE' });

export const authApi = {
  login: (username: string, password: string) =>
    postJson<{ success: boolean; user: UserProfile; message?: string }>('/auth/login', {
      username,
      password,
    }),
  register: (payload: { username: string; password: string; name?: string; email?: string }) =>
    postJson<{ success: boolean; user: UserProfile; message?: string }>('/auth/register', payload),
  logout: () => postJson<{ success: boolean }>('/auth/logout', {}),
  getMe: (signal?: AbortSignal) =>
    requestJson<{
      success: boolean;
      user: UserProfile;
      authenticated?: boolean;
      auth_method?: string;
    }>('/auth/me', { signal }),
  listApiKeys: (signal?: AbortSignal) =>
    requestJson<{ success: boolean; api_keys: ApiKeyItem[]; total: number }>('/auth/api-keys', {
      signal,
    }),
  createApiKey: (name: string) =>
    postJson<{ success: boolean; api_key: ApiKeyItem; key: string }>('/auth/api-keys', { name }),
  revokeApiKey: (keyId: string) => delJson<{ success: boolean }>(`/auth/api-keys/${enc(keyId)}`),
  listUserMemories: (signal?: AbortSignal) =>
    requestJson<{ success: boolean; memories: UserMemoryItem[] }>('/memory', { signal }),
  saveUserMemory: (payload: { content: string; category?: string; tags?: string[] }) =>
    postJson<{ success: boolean; memory: UserMemoryItem }>('/memory', payload),
  deleteUserMemory: (memoryId: string) =>
    delJson<{ success: boolean }>(`/memory?id=${enc(memoryId)}`),
};

export const chatApi = {
  listSessions: (signal?: AbortSignal) =>
    requestJson<{ sessions: BackendSessionSummary[]; total: number }>('/sessions', { signal }),
  createSession: (payload: { title?: string; id?: string; model?: string }) =>
    postJson<BackendSessionSummary>('/sessions', { ...payload, user_id: getActiveUserId() }),
  updateSession: (sessionId: string, payload: { model?: string; title?: string }) =>
    requestJson<{ success: boolean; session: BackendSessionSummary }>(
      `/sessions/${enc(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
  getSessionDetails: (sessionId: string, signal?: AbortSignal) =>
    requestJson<{
      session: BackendSessionSummary;
      messages: BackendRawMessage[];
      pending_approvals?: PendingToolApproval[];
    }>(`/sessions/${enc(sessionId)}`, { signal }),
  deleteSession: (sessionId: string) =>
    delJson<{ status: string; message?: string }>(`/sessions/${enc(sessionId)}`),
  cancelSessionTurn: (sessionId: string) =>
    postJson<{ success: boolean; session_id: string; cancelled: boolean }>(
      `/sessions/${enc(sessionId)}/cancel`,
      {}
    ),
};

export const mcpApi = {
  getMcpToolsStatus: (signal?: AbortSignal) =>
    requestJson<McpToolsStatusResponse>('/mcp/tools', { signal }),
  getMcpCatalog: (signal?: AbortSignal) =>
    requestJson<McpCatalogResponse>('/mcp/catalog', { signal }),
  verifyMcpServer: (server: Partial<McpServerBase>, signal?: AbortSignal) =>
    postJson<McpVerifyResult>('/mcp/verify', { server }, signal),
};

export const modelsApi = {
  listModels: (signal?: AbortSignal) => requestJson<ModelsListResponse>('/models', { signal }),
  saveModel: (payload: { model_id: string; label?: string; description?: string }) =>
    postJson<{ success: boolean; model: ModelCatalogItem }>('/models', payload),
  deleteModel: (modelId: string) =>
    delJson<{ success: boolean; message?: string }>(`/models/${enc(modelId)}`),
  verifyModel: (payload: { model: string }, signal?: AbortSignal) =>
    postJson<ModelVerifyResult>('/models/verify', payload, signal),
};

export const promptsApi = {
  getPrompt: (name = 'system_prompt', signal?: AbortSignal) =>
    requestJson<{ name: string; content: string }>(`/prompts?name=${enc(name)}`, { signal }),
  savePrompt: (name: string, content: string) =>
    postJson<{ success: boolean; name: string; message?: string }>('/prompts', { name, content }),
};

export const skillsApi = {
  listSkills: (signal?: AbortSignal) => requestJson<SkillsListResponse>('/skills', { signal }),
  createSkill: (payload: Partial<SkillItem>) => postJson<SkillItem>('/skills', payload),
  updateSkill: (skillId: string, payload: Partial<SkillItem>) =>
    putJson<SkillItem>(`/skills/${enc(skillId)}`, payload),
  deleteSkill: (skillId: string) =>
    delJson<{ status: string; message?: string }>(`/skills/${enc(skillId)}`),
};

export const automationsApi = {
  listAutomations: (signal?: AbortSignal) =>
    requestJson<{ success: boolean; automations: AutomationItem[]; count: number }>(
      '/automations',
      { signal }
    ),
  createAutomation: (payload: Partial<AutomationItem>) =>
    postJson<{ success: boolean; automation: AutomationItem }>('/automations', payload),
  updateAutomation: (id: string, payload: Partial<AutomationItem>) =>
    putJson<{ success: boolean; automation: AutomationItem }>(`/automations/${enc(id)}`, payload),
  deleteAutomation: (id: string) =>
    delJson<{ success: boolean; message?: string }>(`/automations/${enc(id)}`),
  triggerAutomation: (
    id: string,
    payload: { prompt: string; trigger_source?: 'manual' | 'webhook' }
  ) => postJson<AutomationTriggerResult>(`/automations/${enc(id)}/trigger`, payload),
  listAutomationRuns: (id: string, limit = 20, signal?: AbortSignal) =>
    requestJson<{ success: boolean; runs: AutomationRunItem[]; count: number }>(
      `/automations/${enc(id)}/runs?limit=${enc(String(limit))}`,
      { signal }
    ),
};
