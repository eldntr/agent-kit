import { type NextRequest, NextResponse } from 'next/server';
import { deleteSessionUseCase } from '@/server/use-cases/chat/delete-session';
import { resolveRequestAuth } from '@/server/http/auth';
import { ChatSessionRepository } from '@/infra/db/chat-repo';
import { getPendingInterruptsForThread } from '@/infra/db/checkpointer';
import { withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, updateSessionSchema } from '@/server/http/validation';

export async function GET(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const { sessionId } = await context.params;
    const session = await ChatSessionRepository.getSession(sessionId);
    if (!session || String(session.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }

    const [messages, pending_approvals] = await Promise.all([
      ChatSessionRepository.getMessages(sessionId),
      getPendingInterruptsForThread(sessionId),
    ]);

    return NextResponse.json({
      session,
      messages,
      pending_approvals,
    });
  });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, updateSessionSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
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
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const { sessionId } = await context.params;
    const existing = await ChatSessionRepository.getSession(sessionId);
    if (!existing || String(existing.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }

    const deleted = await deleteSessionUseCase(sessionId, auth.userId);
    if (!deleted) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }
    return NextResponse.json({ status: 'success', message: 'Session deleted' });
  });
}
