import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { ChatSessionRepository, SessionFilesRepository } from '@/infra/db/chat-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import {
  isSafeIdentifier,
  parseJsonBody,
  sanitizeFilename,
  saveSessionFileSchema,
} from '@/server/http/validation';
import { syncFileToSandbox } from '@/infra/sandbox/runner';

export async function GET(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { sessionId } = await context.params;
    if (!sessionId || !isSafeIdentifier(sessionId)) {
      throw new AppError(400, 'INVALID_SESSION_ID', 'Valid session ID is required');
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      throw new AppError(404, 'NOT_FOUND', 'Session not found');
    }

    const files = await SessionFilesRepository.listFiles(sessionId, auth.userId);
    return NextResponse.json({
      success: true,
      session_id: sessionId,
      total_files: files.length,
      files,
    });
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  return withApiHandler(req, async () => {
    const { sessionId } = await context.params;
    if (!sessionId || !isSafeIdentifier(sessionId)) {
      throw new AppError(400, 'INVALID_SESSION_ID', 'Valid session ID is required');
    }

    const parsed = await parseJsonBody(req, saveSessionFileSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const safeFilename = sanitizeFilename(body.filename);
    if (!safeFilename) {
      throw new AppError(400, 'INVALID_FILENAME', 'Invalid filename');
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      throw new AppError(404, 'NOT_FOUND', 'Session not found');
    }

    const encoding = body.encoding === 'base64' ? 'base64' : 'utf8';
    const saved = await SessionFilesRepository.saveFile({
      sessionId,
      userId: auth.userId,
      filename: safeFilename,
      content: body.content,
      encoding,
      fileType: body.file_type,
      summary: body.summary,
    });

    if (encoding === 'utf8') {
      await syncFileToSandbox(sessionId, saved.filename, saved.content, auth.userId, 'data');
    }

    return NextResponse.json({
      success: true,
      file: {
        id: saved.id,
        session_id: saved.session_id,
        filename: saved.filename,
        file_type: saved.file_type,
        size_bytes: saved.size_bytes,
        summary: saved.summary,
        created_at: saved.created_at,
      },
    });
  });
}
