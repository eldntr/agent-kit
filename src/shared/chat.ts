export type ToolStatus = 'running' | 'done';

export interface ToolTraceItem {
  id?: string;
  tool: string;
  input: unknown;
  output: unknown;
  status: ToolStatus;
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  id?: string | number;
  task?: string;
  title?: string;
  content?: string;
  name?: string;
  description?: string;
  status?: TodoStatus;
}

export interface ReasoningStepBlock {
  type: 'reasoning_step';
  id?: string;
  title?: string;
  thought?: string;
  tools: ToolTraceItem[];
  status?: ToolStatus;
}

export interface TextBlock {
  type: 'text';
  content: string;
}

export interface TodoBlock {
  type: 'todo';
}

export interface LegacyToolBlock {
  type: 'tool';
  id?: string;
  tool: string;
  input: unknown;
  output: unknown;
  status?: ToolStatus;
}

export type MessageBlock = ReasoningStepBlock | TextBlock | TodoBlock | LegacyToolBlock;

export interface ChatAttachment {
  name: string;
  mime_type?: string;
  data_url?: string;
  text_content?: string;
}

export interface PendingToolApproval {
  approval_id: string;
  tool: string;
  input: unknown;
  status: 'pending' | 'approved' | 'rejected';
  note?: string;
}

export interface MessageUsage {
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  duration_ms: number;
  fallback_used?: boolean;
}

export interface ArtifactRef {
  kind: 'file' | 'chart';
  name: string;
  url: string;
  mimeType?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thought?: string;
  tools?: ToolTraceItem[];
  todos?: TodoItem[];
  blocks?: MessageBlock[];
  artifacts?: ArtifactRef[];
  approvals?: PendingToolApproval[];
  usage?: MessageUsage;
  statusText?: string;
  attachments?: ChatAttachment[];
  isStreaming?: boolean;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  memory: string[];
  todos: TodoItem[];
  createdAt?: string;
  automation_slug?: string;
  automation_id?: string;
  automation_name?: string;
  decision?: string;
  model?: string;
  messages: ChatMessage[];
  loaded: boolean;
}

export interface AttachedFile {
  name: string;
  url: string;
  type: 'csv' | 'json' | 'text';
}

export interface BackendRawMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thoughts?: string[];
  tool_traces?: Array<{
    id?: string;
    tool: string;
    input: unknown;
    output: unknown;
  }>;
  todos?: TodoItem[];
  blocks?: MessageBlock[];
  artifacts?: ArtifactRef[];
  usage?: MessageUsage;
}

export interface BackendSessionSummary {
  id: string;
  user_id?: string;
  title: string;
  memory?: string[];
  todos?: TodoItem[];
  created_at?: string;
  automation_slug?: string;
  automation_id?: string;
  automation_name?: string;
  decision?: string;
  model?: string;
}

export interface ChatStreamEvent {
  step:
    | 'session_meta'
    | 'thought'
    | 'action'
    | 'observation'
    | 'todo'
    | 'memory'
    | 'artifact'
    | 'status'
    | 'approval_required'
    | 'approval_resolved'
    | 'usage'
    | 'answer'
    | 'error'
    | 'done';
  id?: string;
  title?: string;
  content?: string;
  message?: string;
  tool?: string;
  input?: unknown;
  output?: unknown;
  approval_id?: string;
  approved?: boolean;
  note?: string;
  todos?: TodoItem[];
  memory?: string[];
  artifacts?: ArtifactRef[];
  usage?: MessageUsage;
  delta?: string;
  error?: string;
}
