import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ChatSessionRepository } from '@/system/db/chat-repo';
import { parseJsonBody, updateSessionSchema } from '@/system/http/validation';

export async function GET(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { sessionId } = await context.params;
    const session = await ChatSessionRepository.getSession(sessionId);
    if (!session) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }
    const owner = String(session.user_id || 'default');
    if (owner !== auth.userId) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }

    const messages = await ChatSessionRepository.getMessages(sessionId);
    return NextResponse.json({
      session,
      messages,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load session details' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const parsed = await parseJsonBody(req, updateSessionSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { sessionId } = await context.params;
    const existing = await ChatSessionRepository.getSession(sessionId);
    if (!existing || String(existing.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }

    const patch: Record<string, string> = {};

    if (typeof body.model === 'string') {
      const cleanModel = body.model.trim();
      if (!cleanModel || /\s/.test(cleanModel)) {
        return NextResponse.json({ error: 'Invalid model ID format' }, { status: 400 });
      }
      patch.model = cleanModel;
    }

    if (typeof body.title === 'string' && body.title.trim()) {
      patch.title = body.title.trim();
    }

    if (Object.keys(patch).length > 0) {
      await ChatSessionRepository.updateSession(sessionId, patch);
    }

    const updated = await ChatSessionRepository.getSession(sessionId);
    return NextResponse.json({
      success: true,
      session: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update session' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { sessionId } = await context.params;
    const existing = await ChatSessionRepository.getSession(sessionId);
    if (!existing || String(existing.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }

    const deleted = await ChatSessionRepository.deleteSession(sessionId, auth.userId);
    if (!deleted) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }
    return NextResponse.json({ status: 'success', message: 'Session deleted' });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to delete session' },
      { status: 500 }
    );
  }
}
