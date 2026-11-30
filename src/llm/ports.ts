import { PromptsRepository, SkillsRepository, type SkillRecord } from '../system/db/catalog-repo';
import {
  ChatSessionRepository,
  SessionFilesRepository,
  UserMemoryRepository,
  type SessionFileRecord,
  type UserMemoryRecord,
} from '../system/db/chat-repo';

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

export interface MemoryStorePort {
  saveMemory(params: {
    userId: string;
    content: string;
    category?: string;
    tags?: string[];
  }): Promise<UserMemoryRecord>;
  listMemories(userId: string, limit?: number): Promise<UserMemoryRecord[]>;
  searchMemories(userId: string, query: string, limit?: number): Promise<UserMemoryRecord[]>;
  deleteMemory(idOrKeyword: string, userId: string): Promise<number>;
}

export interface PromptStorePort {
  getPrompt(name: string): Promise<string>;
}

export interface SkillStorePort {
  matchSkillsForQuery(
    userText: string,
    userId?: string,
    activeSkills?: string[]
  ): Promise<Pick<SkillRecord, 'name' | 'title' | 'content'>[]>;
}

export interface SessionFileStorePort {
  saveFile(params: {
    sessionId: string;
    userId?: string;
    filename: string;
    content: string;
    encoding?: 'utf8' | 'base64';
    fileType?: 'csv' | 'json' | 'txt' | 'png' | 'other';
    summary?: string;
  }): Promise<SessionFileRecord>;
}

export interface AgentRuntimePorts {
  sessions: SessionStorePort;
  memories: MemoryStorePort;
  prompts: PromptStorePort;
  skills: SkillStorePort;
  files: SessionFileStorePort;
}

export function createDefaultAgentRuntimePorts(): AgentRuntimePorts {
  return {
    sessions: ChatSessionRepository,
    memories: UserMemoryRepository,
    prompts: PromptsRepository,
    skills: SkillsRepository,
    files: SessionFilesRepository,
  };
}

export function resolveAgentRuntimePorts(
  overrides?: Partial<AgentRuntimePorts>
): AgentRuntimePorts {
  const defaults = createDefaultAgentRuntimePorts();
  if (!overrides) return defaults;
  return {
    sessions: overrides.sessions ?? defaults.sessions,
    memories: overrides.memories ?? defaults.memories,
    prompts: overrides.prompts ?? defaults.prompts,
    skills: overrides.skills ?? defaults.skills,
    files: overrides.files ?? defaults.files,
  };
}
