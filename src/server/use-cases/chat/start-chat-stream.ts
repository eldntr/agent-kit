import 'server-only';
import { streamAgentChat } from '../../../agent/runtime';
import type { AgentEvent, ChatStreamPayload } from '../../../agent/types';
import { createDefaultAgentRuntimePorts } from '../../agent-runtime';
import { registerActiveChatTurn } from './turn-registry';

/**
 * Formats an internal `AgentEvent` into `@langchain/langgraph-sdk` `FetchStreamTransport` SSE frames.
 */
export function formatLangGraphSseFrames(event: AgentEvent): string[] {
  if (event.step === 'lg_message' && event.lg_message) {
    return [`event: messages\ndata: ${JSON.stringify(event.lg_message)}\n\n`];
  }
  if (event.step === 'approval_required') {
    return [
      `event: values\ndata: ${JSON.stringify({
        __interrupt__: [
          {
            id: event.approval_id,
            value: {
              approval_id: event.approval_id,
              tool: event.tool,
              input: event.input,
              ...(event.id ? { tool_call_id: event.id } : {}),
              status: 'pending',
            },
          },
        ],
      })}\n\n`,
      `event: custom\ndata: ${JSON.stringify(event)}\n\n`,
    ];
  }
  if (event.step === 'error') {
    return [
      `event: error\ndata: ${JSON.stringify({ error: 'Error', message: event.error || 'Stream error' })}\n\n`,
    ];
  }
  if (
    event.step === 'thought' ||
    event.step === 'action' ||
    event.step === 'observation' ||
    event.step === 'answer'
  ) {
    return [];
  }
  return [`event: custom\ndata: ${JSON.stringify(event)}\n\n`];
}

/**
 * Starts a decoupled LangGraph SSE turn (covering both normal turns and HITL `resume`).
 */
export function startChatTurnStream(params: { payload: ChatStreamPayload; userId: string }): {
  stream: ReadableStream<Uint8Array>;
  turnId: string;
} {
  const ports = createDefaultAgentRuntimePorts();
  const encoder = new TextEncoder();
  const turnController = new AbortController();
  const { turnId, unregister } = registerActiveChatTurn({
    sessionId: params.payload.session_id,
    userId: params.userId,
    controller: turnController,
  });

  let clientDetached = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(streamController) {
      const enqueueRaw = (rawFrame: string): void => {
        if (clientDetached || turnController.signal.aborted) return;
        try {
          streamController.enqueue(encoder.encode(rawFrame));
        } catch {
          clientDetached = true;
        }
      };

      try {
        enqueueRaw(`event: metadata\ndata: ${JSON.stringify({ run_id: turnId })}\n\n`);
        for await (const event of streamAgentChat(
          params.payload,
          params.userId,
          turnController.signal,
          ports
        )) {
          for (const frame of formatLangGraphSseFrames(event)) {
            enqueueRaw(frame);
          }
        }
      } catch (err: any) {
        if (!turnController.signal.aborted && !clientDetached) {
          const message = err?.message || String(err);
          enqueueRaw(`event: error\ndata: ${JSON.stringify({ error: 'Error', message })}\n\n`);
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
      clientDetached = true;
    },
  });

  return { stream, turnId };
}
