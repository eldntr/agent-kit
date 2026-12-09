import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseMessage } from '@langchain/core/messages';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import {
  type ApprovalPolicyConfig,
  type ArtifactRef,
  type BuiltInToolsConfig,
  DEFAULT_APPROVAL_POLICY,
  type ToolAnnotationsHint,
} from '../shared';
import type { ApprovalMode } from './policy/approval-policy';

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

export interface LlmModelRequest {
  model: string;
  temperature?: number;
  maxTokens?: number;
  maxRetries?: number;
  streaming?: boolean;
}

export interface LlmPort {
  getDefaultModelId(): string;
  createChatModel(req: LlmModelRequest): BaseChatModel;
  completeOnce?(req: {
    model: string;
    messages: BaseMessage[];
    maxTokens?: number;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<string>;
}

export interface CheckpointerPort {
  getSaver(): Promise<BaseCheckpointSaver>;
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
  serviceName: string;
  maxIterations: number;
  subagentMaxIterations: number;
  subagentMaxDepth: number;
  maxTemperature: number;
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
  serviceName: 'agent-kit',
  maxIterations: 15,
  subagentMaxIterations: 8,
  subagentMaxDepth: 1,
  maxTemperature: 1.5,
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
  llm: LlmPort;
  mcp: McpToolsPort;
  checkpointer?: CheckpointerPort;
  sandbox: SandboxExecPort;
  services: ServiceCatalogPort;
  outboundGuard: OutboundGuardPort;
  config: AgentRuntimeConfig;
  logger?: {
    warn(message: string, meta?: Record<string, unknown>): void;
  };
}
