import { type NextRequest } from 'next/server';
import { streamAgentChat } from '@/llm/orchestrator';
import type { ChatStreamPayload } from '@/llm/types';
import { resolveRequestAuth } from '@/system/auth';
import { AppError, withApiHandler } from '@/system/http/api-handler';
import { chatStreamSchema, parseJsonBody } from '@/system/http/validation';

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

    const encoder = new TextEncoder();
    const controller = new AbortController();

    const onReqAbort = () => controller.abort();
    req.signal.addEventListener('abort', onReqAbort, { once: true });

    let streamClosed = false;

    const stream = new ReadableStream({
      async start(streamController) {
        const safeEnqueue = (data: unknown): boolean => {
          if (streamClosed || controller.signal.aborted) return false;
          try {
            streamController.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
            return true;
          } catch {
            streamClosed = true;
            controller.abort();
            return false;
          }
        };

        try {
          for await (const eventData of streamAgentChat(payload, auth.userId, controller.signal)) {
            if (!safeEnqueue(eventData)) break;
          }
        } catch (err: any) {
          if (!controller.signal.aborted && !streamClosed) {
            safeEnqueue({
              step: 'error',
              error: err?.message || String(err),
            });
          }
        } finally {
          req.signal.removeEventListener('abort', onReqAbort);
          if (!streamClosed) {
            streamClosed = true;
            try {
              streamController.close();
            } catch {
              // ignore already-closed controller
            }
          }
        }
      },
      cancel() {
        streamClosed = true;
        controller.abort();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  });
}
