import {
  type ApprovalPolicyConfig,
  type ArtifactRef,
  type BuiltInToolsConfig,
  DEFAULT_APPROVAL_POLICY,
  type ToolAnnotationsHint,
} from '../shared';
import type { ApprovalDecision, ApprovalMode } from './policy/approval-policy';

export interface SessionStorePort {
  getSession(sessionId: string): Promise<any | null>;
  getMessages(sessionId: string): Promise<any[]>;
  ensureSession(
    sessionId: string,
    title?: string,
    userId?: string,
    metadata?: Record<string, any>
  ): Promise<any>;
  updateSession(sessionId: string, patch: Record<string, any>): Promise<void>;
  updateSessionTitle(sessionId: string, title: string): Promise<void>;
  addMessage(params: {
    session_id: string;
    user_id?: string;
    role: string;
    content: string;
    thoughts?: string[];
    tool_traces?: any[];
    todos?: any[];
    blocks?: any[];
    artifacts?: any[];
    usage?: Record<string, any>;
  }): Promise<any>;
  updateTodos(sessionId: string, todos: any[]): Promise<any[]>;
  addMemoryItem(sessionId: string, fact: string): Promise<string[]>;
  removeMemoryItem(sessionId: string, keyword: string): Promise<string[]>;
}

export interface UserMemoryEntry {
  id: string;
  user_id: string;
  content: string;
  category: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface MemoryStorePort {
  saveMemory(params: {
    userId: string;
    content: string;
    category?: string;
    tags?: string[];
  }): Promise<UserMemoryEntry>;
  listMemories(userId: string, limit?: number): Promise<UserMemoryEntry[]>;
  searchMemories(userId: string, query: string, limit?: number): Promise<UserMemoryEntry[]>;
  deleteMemory(idOrKeyword: string, userId: string): Promise<number>;
}

export interface PromptStorePort {
  getPrompt(name: string): Promise<string>;
}

export interface SkillEntry {
  name: string;
  title: string;
  user_id: string;
  content: string;
}

export interface SkillStorePort {
  getSkill(nameOrId: string, userId?: string): Promise<SkillEntry | null>;
  listSkills(userId?: string): Promise<SkillEntry[]>;
  matchSkillsForQuery(
    userText: string,
    userId?: string,
    activeSkills?: string[]
  ): Promise<Pick<SkillEntry, 'name' | 'title' | 'content'>[]>;
}

export interface PublishArtifactParams {
  sessionId: string;
  userId: string;
  filename: string;
  content: string;
  encoding?: 'utf8' | 'base64';
  fileType?: 'csv' | 'json' | 'txt' | 'png' | 'other';
  summary?: string;
  mimeType?: string;
  syncToSandbox?: boolean;
}

export interface ArtifactServicePort {
  publishSessionArtifact(params: PublishArtifactParams): Promise<ArtifactRef>;
}

export interface LlmCompletionRequest {
  model: string;
  fallbackModels?: ReadonlyArray<string>;
  messages: any[];
  tools?: any[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  maxRetries?: number;
  baseDelayMs?: number;
  onStatus?: (message: string) => void;
}

export interface LlmStreamPort {
  getDefaultModelId(): string;
  streamCompletion(req: LlmCompletionRequest): Promise<{
    stream: AsyncIterable<any>;
    modelUsed: string;
    fallbackUsed: boolean;
  }>;
  completeOnce?(req: {
    model: string;
    messages: any[];
    maxTokens?: number;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<string>;
}

export interface McpToolDescriptor {
  prefixedName: string;
  originalName: string;
  serverName: string;
  description: string;
  inputSchema: Record<string, any>;
  serverConfig: Record<string, any>;
  annotations?: ToolAnnotationsHint;
}

export interface McpToolsPort {
  getSystemTools(): Promise<McpToolDescriptor[]>;
  loadCustomTools(servers: Record<string, any>[]): Promise<McpToolDescriptor[]>;
  executeToolCall(
    entry: McpToolDescriptor,
    args: Record<string, any>,
    signal?: AbortSignal
  ): Promise<any>;
}

export interface ApprovalBrokerPort {
  createPendingApproval(params: {
    userId: string;
    sessionId: string;
    tool: string;
    input: Record<string, unknown>;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): { approvalId: string; promise: Promise<ApprovalDecision> };
}

export interface SandboxExecPort {
  runCommand(params: {
    sessionId: string;
    userId: string;
    runtime: 'bash' | 'python';
    code: string;
    signal?: AbortSignal;
  }): Promise<{ textOutput: string; artifacts: ArtifactRef[] }>;
}

export interface ServiceCatalogEntry {
  name: string;
  url: string;
  timeout_ms: number;
  default_limit?: number;
  is_system?: boolean;
  headers?: Record<string, string>;
}

export interface ServiceCatalogPort {
  getService(name: string): Promise<ServiceCatalogEntry | null>;
}

export interface OutboundGuardPort {
  assertSafeUrl(rawUrl: string): Promise<URL>;
}

export interface AgentRuntimeConfig {
  maxIterations: number;
  maxContextMessages: number;
  maxContextTokens: number;
  compactKeepRecent: number;
  defaultTemperature: number;
  defaultApprovalMode: ApprovalMode;
  approvalPolicy: ApprovalPolicyConfig;
  maxRetries: number;
  retryBaseDelayMs: number;
  fallbackModels: string[];
  maxToolOutputChars: number;
  tools: BuiltInToolsConfig;
}

export const DEFAULT_AGENT_RUNTIME_CONFIG: AgentRuntimeConfig = {
  maxIterations: 15,
  maxContextMessages: 40,
  maxContextTokens: 28_000,
  compactKeepRecent: 12,
  defaultTemperature: 0.3,
  defaultApprovalMode: 'side_effects',
  approvalPolicy: DEFAULT_APPROVAL_POLICY,
  maxRetries: 2,
  retryBaseDelayMs: 600,
  fallbackModels: [],
  maxToolOutputChars: 4000,
  tools: {},
};

export interface AgentRuntimePorts {
  sessions: SessionStorePort;
  memories: MemoryStorePort;
  prompts: PromptStorePort;
  skills: SkillStorePort;
  artifacts: ArtifactServicePort;
  llm: LlmStreamPort;
  mcp: McpToolsPort;
  approval: ApprovalBrokerPort;
  sandbox: SandboxExecPort;
  services: ServiceCatalogPort;
  outboundGuard: OutboundGuardPort;
  config: AgentRuntimeConfig;
  logger?: {
    warn(message: string, meta?: Record<string, unknown>): void;
  };
}
