import { type NextRequest, NextResponse } from 'next/server';
import type { ChatStreamPayload } from '@/agent/types';
import { ChatSessionRepository } from '@/infra/db/chat-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { resolveRequestAuth } from '@/server/http/auth';
import { chatStreamSchema, validateBody } from '@/server/http/validation';
import { startChatTurnStream } from '@/server/use-cases/chat/start-chat-stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface StreamRequestBody {
  input?: Record<string, unknown> | null;
  command?: {
    resume?: {
      approval_id?: unknown;
      tool?: unknown;
      approved?: unknown;
      note?: unknown;
    };
  };
  config?: {
    configurable?: {
      thread_id?: string;
    };
  };
  user_id?: string;
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    let body: StreamRequestBody & Record<string, unknown>;
    try {
      body = (await req.json()) as StreamRequestBody & Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const inputObj = body.input && typeof body.input === 'object' ? body.input : body;
    const requestedUserId =
      typeof inputObj.user_id === 'string'
        ? inputObj.user_id
        : typeof body.user_id === 'string'
          ? body.user_id
          : undefined;
    const auth = await resolveRequestAuth(req, requestedUserId, 'chat:stream');
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const threadId =
      (typeof body.config?.configurable?.thread_id === 'string' &&
        body.config.configurable.thread_id.trim()) ||
      (typeof inputObj.session_id === 'string' && inputObj.session_id.trim()) ||
      undefined;

    const sseHeaders = (turnId: string) => ({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Turn-ID': turnId,
    });

    const resumePayload = body.command?.resume;
    if (resumePayload && typeof resumePayload === 'object') {
      if (typeof resumePayload.approved !== 'boolean' || !threadId) {
        return NextResponse.json(
          { error: 'command.resume requires thread_id and boolean approved' },
          { status: 400 }
        );
      }

      const session = await ChatSessionRepository.getSession(threadId);
      if (!session) {
        return NextResponse.json({ error: 'Session not found' }, { status: 404 });
      }
      if (
        String(session.user_id || 'default') !== auth.userId &&
        String(session.owner_id || '') !== auth.userId
      ) {
        return NextResponse.json(
          { error: 'Forbidden: session belongs to another account' },
          { status: 403 }
        );
      }

      const { stream, turnId } = startChatTurnStream({
        payload: {
          messages: [],
          session_id: threadId,
          user_id: auth.userId,
          resume: {
            approved: resumePayload.approved,
            ...(typeof resumePayload.approval_id === 'string'
              ? { approval_id: resumePayload.approval_id }
              : {}),
            ...(typeof resumePayload.tool === 'string' ? { tool: resumePayload.tool } : {}),
            ...(typeof resumePayload.note === 'string' && resumePayload.note.trim()
              ? { note: resumePayload.note.trim() }
              : {}),
          },
        },
        userId: auth.userId,
      });
      return new Response(stream, { headers: sseHeaders(turnId) });
    }

    const normalizedMessages = Array.isArray(inputObj.messages)
      ? inputObj.messages.map((m) => {
          if (!m || typeof m !== 'object') return m;
          const rec = m as Record<string, unknown>;
          if (typeof rec.role === 'string') return rec;
          const mappedRole =
            rec.type === 'human'
              ? 'user'
              : rec.type === 'ai'
                ? 'assistant'
                : String(rec.type || 'user');
          return { ...rec, role: mappedRole };
        })
      : inputObj.messages;

    const rawChatInput: Record<string, unknown> = {
      ...inputObj,
      ...(normalizedMessages !== undefined ? { messages: normalizedMessages } : {}),
      ...(inputObj.session_id || !threadId ? {} : { session_id: threadId }),
    };
    const validated = validateBody(chatStreamSchema, rawChatInput);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const { stream, turnId } = startChatTurnStream({
      payload: validated.data as ChatStreamPayload,
      userId: auth.userId,
    });
    return new Response(stream, { headers: sseHeaders(turnId) });
  });
}
