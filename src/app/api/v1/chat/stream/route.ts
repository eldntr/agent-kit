import type { NextRequest } from 'next/server';
import type { ChatStreamPayload } from '@/agent/types';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { resolveRequestAuth } from '@/server/http/auth';
import { chatStreamSchema, parseJsonBody } from '@/server/http/validation';
import { startChatTurnStream } from '@/server/use-cases/chat/start-chat-stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, chatStreamSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data as ChatStreamPayload;
    const auth = await resolveRequestAuth(req, payload.user_id, 'chat:stream');
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { stream, turnId } = startChatTurnStream({
      payload,
      userId: auth.userId,
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Turn-ID': turnId,
      },
    });
  });
}
