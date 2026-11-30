import { streamAgentChat } from '../../../agent/orchestrator';
import type { ChatStreamPayload } from '../../../agent/types';
import { createDefaultAgentRuntimePorts } from '../../wiring/agent-runtime';
import { registerActiveChatTurn } from './turn-registry';

/**
 * Starts a decoupled agent turn and returns a ReadableStream of SSE frames.
 * Browser disconnects/refreshes detach the SSE writer WITHOUT aborting the agent turn so the
 * turn completes and persists to MongoDB unless explicitly cancelled via `POST /cancel`.
 */
export function startChatTurnStream(params: { payload: ChatStreamPayload; userId: string }): {
  stream: ReadableStream<Uint8Array>;
  turnId: string;
} {
  const encoder = new TextEncoder();
  const turnController = new AbortController();
  const { turnId, unregister } = registerActiveChatTurn({
    sessionId: params.payload.session_id,
    userId: params.userId,
    controller: turnController,
  });

  const ports = createDefaultAgentRuntimePorts();
  let clientDetached = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(streamController) {
      const tryEnqueue = (data: unknown): void => {
        if (clientDetached || turnController.signal.aborted) return;
        try {
          streamController.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          // Client socket closed: detach UI listener, let the agent turn finish & persist!
          clientDetached = true;
        }
      };

      try {
        for await (const eventData of streamAgentChat(
          params.payload,
          params.userId,
          turnController.signal,
          ports
        )) {
          tryEnqueue(eventData);
        }
      } catch (err: any) {
        if (!turnController.signal.aborted && !clientDetached) {
          tryEnqueue({
            step: 'error',
            error: err?.message || String(err),
          });
        }
      } finally {
        unregister();
        if (!clientDetached) {
          clientDetached = true;
          try {
            streamController.close();
          } catch {
            // ignore already-closed stream controller
          }
        }
      }
    },
    cancel() {
      // Browser closed/refreshed tab: detach SSE writer without aborting turnController!
      clientDetached = true;
    },
  });

  return { stream, turnId };
}
