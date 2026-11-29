// ==================== Models ====================

export type ModelProvider = 'openrouter';

export interface ModelCatalogItem {
  id?: string;
  user_id?: string;
  model_id: string;
  label: string;
  provider: ModelProvider;
  description?: string;
  is_default?: boolean;
  is_system?: boolean;
  is_active?: boolean;
}

export interface ModelsListResponse {
  models: ModelCatalogItem[];
  default_model: string;
  total: number;
}

export interface ModelVerifyResult {
  status: 'online' | 'error';
  model?: string;
  provider?: ModelProvider;
  latency_ms?: number;
  reply_preview?: string;
  message: string;
}

// ==================== Skills ====================

export type SkillCategory = 'trading' | 'research' | 'coding' | 'general';

export interface SkillItem {
  id: string;
  user_id: string;
  name: string;
  title: string;
  category: SkillCategory | string;
  description: string;
  triggers: string[];
  content: string;
  is_public: boolean;
  is_system: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SkillFormValues {
  name: string;
  title: string;
  category: SkillCategory | string;
  description: string;
  triggers: string;
  content: string;
  is_public: boolean;
}

export interface SkillsListResponse {
  skills: SkillItem[];
  hub_skills?: SkillItem[];
  my_skills?: SkillItem[];
  total: number;
}

// ==================== MCP Ecosystem ====================

export type McpTransport = 'sse' | 'streamable_http' | 'http';

export type McpCategory =
  | 'trading'
  | 'developer'
  | 'database'
  | 'research'
  | 'general';

export interface McpServerBase {
  id?: string;
  name: string;
  label?: string;
  url: string;
  transport: McpTransport | string;
  description?: string;
  category?: McpCategory | string;
  headers?: Record<string, string>;
  is_public?: boolean;
  is_system?: boolean;
  is_active?: boolean;
  tools_preview?: string[];
}

export interface CustomMcpServer extends McpServerBase {
  is_custom: true;
}

export interface McpServerStatusEntry {
  url: string;
  transport: string;
  description?: string;
}

export interface McpToolSummary {
  name: string;
  description: string;
}

export interface McpToolsStatusResponse {
  servers: Record<string, McpServerStatusEntry>;
  tools: McpToolSummary[];
  total_tools: number;
}

export interface McpCatalogResponse {
  servers?: McpServerBase[];
  catalog?: McpServerBase[];
  total?: number;
}

export interface McpVerifyResult {
  status: 'online' | 'error';
  message: string;
  tools?: Array<{ name: string; description: string }>;
}
