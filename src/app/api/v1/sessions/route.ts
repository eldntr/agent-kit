import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ChatSessionRepository } from '@/system/db/chat-repo';
import { createSessionSchema, parseJsonBody } from '@/system/http/validation';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '50');
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 50;
    const items = await ChatSessionRepository.listSessions(auth.userId, limit);
    return NextResponse.json({
      sessions: items,
      total: items.length,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to list sessions' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, createSessionSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const initialModel = payload.model?.trim() ? payload.model.trim() : undefined;
    const session = await ChatSessionRepository.createSession(
      payload.title || 'New chat',
      payload.id,
      auth.userId,
      initialModel ? { model: initialModel } : undefined
    );
    return NextResponse.json(session);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to create session' },
      { status: 500 }
    );
  }
}
