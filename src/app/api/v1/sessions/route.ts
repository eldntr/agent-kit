import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { ChatSessionRepository } from '@/infra/db/chat-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { createSessionSchema, parseJsonBody } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '50');
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 50;
    const items = await ChatSessionRepository.listSessions(auth.userId, limit);
    return NextResponse.json({
      sessions: items,
      total: items.length,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, createSessionSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const initialModel = payload.model?.trim() ? payload.model.trim() : undefined;
    const session = await ChatSessionRepository.createSession(
      payload.title || 'New chat',
      payload.id,
      auth.userId,
      initialModel ? { model: initialModel } : undefined
    );
    return NextResponse.json(session);
  });
}
