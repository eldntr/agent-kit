export type ToolStatus = 'running' | 'done';

export interface TodoItem {
  id?: string | number;
  task?: string;
  title?: string;
  content?: string;
  name?: string;
  description?: string;
  status?: 'pending' | 'in_progress' | 'completed';
}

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
  tool_call_id?: string;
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
  messages: BackendRawMessage[];
  pendingApprovals?: PendingToolApproval[];
  loaded: boolean;
}
