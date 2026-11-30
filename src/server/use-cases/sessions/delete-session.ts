import { ChatSessionRepository, SessionFilesRepository } from '../../../system/db/chat-repo';
import { normalizeUserId } from '../../../system/db/chat/shared';
import { cleanupSessionSandbox } from '../../../system/sandbox/runner';

/**
 * Application use-case for deleting a chat session and all associated external resources
 * (sandbox containers/directories, stored session files, and MongoDB records).
 */
export async function deleteSessionUseCase(sessionId: string, userId?: string): Promise<boolean> {
  const existing = await ChatSessionRepository.getSession(sessionId);
  if (!existing) return false;

  const existingOwner = normalizeUserId(existing.user_id);
  if (userId !== undefined && existingOwner !== normalizeUserId(userId)) {
    return false;
  }

  await cleanupSessionSandbox(sessionId, existingOwner).catch(() => {});
  await SessionFilesRepository.deleteSessionFiles(sessionId, existingOwner).catch(() => {});
  return ChatSessionRepository.deleteSession(sessionId, userId);
}
