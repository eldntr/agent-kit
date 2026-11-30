import type { ArtifactRef } from '../shared';
import type { ApprovalMode } from './policy/approval-policy';

export const DEFAULT_TITLES = new Set(['New chat', 'New Chat', 'Percakapan baru', '']);

export interface ChatAttachmentInput {
  name: string;
  mime_type?: string;
  data_url?: string;
  text_content?: string;
}

export interface AgentUsageSummary {
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  duration_ms: number;
  fallback_used?: boolean;
}

export interface ChatStreamPayload {
  messages: { role: string; content: string }[];
  session_id?: string;
  user_id?: string;
  active_skills?: string[];
  allowed_tools?: string[];
  custom_rules?: string;
  extra_context?: string;
  custom_mcps?: Record<string, any>[];
  system_prompt?: string;
  model?: string;
  fallback_models?: string[];
  temperature?: number;
  approval_mode?: ApprovalMode;
  attachments?: ChatAttachmentInput[];
  max_iterations?: number;
  depth?: number;
  headless?: boolean;
}

export type AgentStepType =
  | 'thought'
  | 'action'
  | 'observation'
  | 'answer'
  | 'todo'
  | 'memory'
  | 'artifact'
  | 'session_meta'
  | 'status'
  | 'approval_required'
  | 'approval_resolved'
  | 'usage'
  | 'done'
  | 'error';

export interface AgentEvent {
  step: AgentStepType;
  content?: string;
  message?: string;
  tool?: string;
  input?: Record<string, any>;
  output?: any;
  id?: string;
  approval_id?: string;
  approved?: boolean;
  note?: string;
  delta?: string;
  todos?: any[];
  memory?: string[];
  artifacts?: ArtifactRef[];
  session_id?: string;
  title?: string;
  usage?: AgentUsageSummary;
  error?: string;
}

export interface ToolTrace {
  id: string;
  tool: string;
  input: Record<string, any>;
  output: any;
  status: 'running' | 'done' | 'error';
}

export interface ReasoningStepBlock {
  type: 'reasoning_step';
  id: string;
  thought: string;
  tools: ToolTrace[];
  status: 'running' | 'done';
}

export interface TextBlock {
  type: 'text';
  content: string;
}

export interface TodoBlock {
  type: 'todo';
}

export type AgentBlock = ReasoningStepBlock | TextBlock | TodoBlock | Record<string, any>;
