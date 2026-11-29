import { type NextRequest, NextResponse } from 'next/server';
import { streamAgentChat } from '@/llm/orchestrator';
import type { ChatStreamPayload } from '@/llm/types';
import { resolveRequestAuth } from '@/system/auth';
import { chatStreamSchema, parseJsonBody } from '@/system/http/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, chatStreamSchema);
  if (!parsed.ok) return parsed.response;

  const payload = parsed.data as ChatStreamPayload;
  const auth = await resolveRequestAuth(req, payload.user_id, 'chat:stream');
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
  }

  const encoder = new TextEncoder();
  const controller = new AbortController();

  const onReqAbort = () => controller.abort();
  req.signal.addEventListener('abort', onReqAbort, { once: true });

  const stream = new ReadableStream({
    async start(streamController) {
      try {
        for await (const eventData of streamAgentChat(payload, auth.userId, controller.signal)) {
          if (controller.signal.aborted) break;
          const sseChunk = `data: ${JSON.stringify(eventData)}\n\n`;
          streamController.enqueue(encoder.encode(sseChunk));
        }
      } catch (err: any) {
        if (!controller.signal.aborted) {
          const errChunk = `data: ${JSON.stringify({
            step: 'error',
            error: err?.message || String(err),
          })}\n\n`;
          streamController.enqueue(encoder.encode(errChunk));
        }
      } finally {
        req.signal.removeEventListener('abort', onReqAbort);
        try {
          streamController.close();
        } catch {
          // ignore already-closed controller
        }
      }
    },
    cancel() {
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
}
