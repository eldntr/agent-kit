import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ChatSessionRepository, SessionFilesRepository } from '@/system/db/chat-repo';
import {
  isSafeIdentifier,
  parseJsonBody,
  sanitizeFilename,
  saveSessionFileSchema,
} from '@/system/http/validation';
import { syncFileToSandbox } from '@/system/sandbox/runner';

export async function GET(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { sessionId } = await context.params;
    if (!sessionId || !isSafeIdentifier(sessionId)) {
      return NextResponse.json({ error: 'Valid session ID is required' }, { status: 400 });
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    const files = await SessionFilesRepository.listFiles(sessionId, auth.userId);
    return NextResponse.json({
      success: true,
      session_id: sessionId,
      total_files: files.length,
      files,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to list session files' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await context.params;
    if (!sessionId || !isSafeIdentifier(sessionId)) {
      return NextResponse.json({ error: 'Valid session ID is required' }, { status: 400 });
    }

    const parsed = await parseJsonBody(req, saveSessionFileSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const safeFilename = sanitizeFilename(body.filename);
    if (!safeFilename) {
      return NextResponse.json({ error: 'Invalid filename' }, { status: 400 });
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to save session file' },
      { status: 500 }
    );
  }
}
