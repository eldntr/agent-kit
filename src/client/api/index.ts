import { authApi } from './auth.api';
import { automationsApi } from './automations.api';
import { chatApi } from './chat.api';
import { mcpApi } from './mcp.api';
import { modelsApi } from './models.api';
import { promptsApi } from './prompts.api';
import { skillsApi } from './skills.api';

export {
  ApiError,
  getActiveUserId,
  getUserIdStorageKey,
  setStoragePrefix,
} from './http';
export { authApi } from './auth.api';
export { automationsApi } from './automations.api';
export { chatApi, type ChatStreamRequestPayload } from './chat.api';
export { mcpApi } from './mcp.api';
export { modelsApi } from './models.api';
export { promptsApi } from './prompts.api';
export { skillsApi } from './skills.api';

export const agentApi = {
  ...authApi,
  ...promptsApi,
  ...modelsApi,
  ...mcpApi,
  ...automationsApi,
  ...skillsApi,
  ...chatApi,
};
