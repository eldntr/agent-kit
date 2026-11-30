import type {
  ApprovalMode,
  BackendRawMessage,
  BackendSessionSummary,
  ChatAttachment,
  McpServerBase,
} from '../../shared';
import { getActiveUserId, openEventStream, requestJson } from './http';

export interface ChatStreamRequestPayload {
  messages: Array<{ role: string; content: string }>;
  custom_mcps?: McpServerBase[];
  active_skills?: string[];
  session_id?: string;
  model?: string;
  fallback_models?: string[];
  temperature?: number;
  system_prompt?: string;
  custom_rules?: string;
  approval_mode?: ApprovalMode;
  attachments?: ChatAttachment[];
}

export const chatApi = {
  listSessions: (signal?: AbortSignal) =>
    requestJson<{ sessions: BackendSessionSummary[]; total: number }>('/sessions', { signal }),

  createSession: (payload: { title?: string; id?: string; model?: string }) =>
    requestJson<BackendSessionSummary>('/sessions', {
      method: 'POST',
      body: JSON.stringify({ ...payload, user_id: getActiveUserId() }),
    }),

  updateSession: (sessionId: string, payload: { model?: string; title?: string }) =>
    requestJson<{ success: boolean; session: BackendSessionSummary }>(
      `/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  getSessionDetails: (sessionId: string, signal?: AbortSignal) =>
    requestJson<{
      session: BackendSessionSummary;
      messages: BackendRawMessage[];
    }>(`/sessions/${encodeURIComponent(sessionId)}`, { signal }),

  deleteSession: (sessionId: string) =>
    requestJson<{ status: string; message?: string }>(
      `/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
      }
    ),

  compactSession: (sessionId: string) =>
    requestJson<{ success: boolean; compacted?: boolean }>(
      `/sessions/${encodeURIComponent(sessionId)}/compact`,
      { method: 'POST' }
    ),

  openChatStream: (payload: ChatStreamRequestPayload, signal?: AbortSignal) =>
    openEventStream('/chat/stream', { ...payload }, signal),

  cancelSessionTurn: (sessionId: string) =>
    requestJson<{ success: boolean; session_id: string; cancelled: boolean }>(
      `/sessions/${encodeURIComponent(sessionId)}/cancel`,
      { method: 'POST' }
    ),

  resolveToolApproval: (approvalId: string, approved: boolean, note?: string) =>
    requestJson<{ success: boolean; approval_id: string; approved: boolean }>(
      `/chat/approvals/${encodeURIComponent(approvalId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ approved, ...(note ? { note } : {}) }),
      }
    ),
};
