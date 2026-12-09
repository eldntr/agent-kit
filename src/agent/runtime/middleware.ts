import { AIMessage, ToolMessage } from '@langchain/core/messages';
import { isGraphInterrupt } from '@langchain/langgraph';
import { type AnyAgentMiddleware, createMiddleware, type InterruptOnConfig } from 'langchain';
import { generateShortId, type ArtifactRef, type TodoItem } from '../../shared';
import { selectSingleStageToolBatch } from '../policy/stage-gate';
import type { AgentRuntimePorts } from '../ports';
import { isToolExecutionEnvelope } from '../tools';
import type { AgentEvent, ToolTrace } from '../types';
import { compactAndPublishToolOutput, formatChartMarkdown } from './tool-output';

function completeToolTrace(
  tracker: AgentRunTracker,
  toolCallId: string,
  toolName: string,
  output: unknown
): void {
  const traceEntry = tracker.traces.find((t) => t.id === toolCallId);
  if (traceEntry) {
    traceEntry.output = output;
    traceEntry.status = 'done';
  }
  tracker.emit({ step: 'observation', tool: toolName, output, id: toolCallId });
}

export interface AgentRunTracker {
  activeModelUsed: string;
  usedFallback: boolean;
  modelCallCount: number;
  currentTurnHasToolCalls: boolean;
  traces: ToolTrace[];
  todos: TodoItem[];
  artifacts: ArtifactRef[];
  thoughts: string[];
  answers: string[];
  eventQueue: AgentEvent[];
  emit: (event: AgentEvent) => void;
}

export interface ToolOutputMiddlewareParams {
  sessionId?: string;
  effUserId: string;
  ports: Pick<AgentRuntimePorts, 'artifacts' | 'config' | 'logger'>;
  tracker: AgentRunTracker;
  onWarning?: (message: string, error?: unknown) => void;
}

/**
 * Creates a mutable per-turn tracker collecting model fallback metadata, traces, artifacts, and SSE events.
 */
export function createRunTracker(
  initialModel: string,
  initialTodos: TodoItem[] = []
): AgentRunTracker {
  const eventQueue: AgentEvent[] = [];
  return {
    activeModelUsed: initialModel,
    usedFallback: false,
    modelCallCount: 0,
    currentTurnHasToolCalls: false,
    traces: [],
    todos: [...initialTodos],
    artifacts: [],
    thoughts: [],
    answers: [],
    eventQueue,
    emit(event: AgentEvent) {
      eventQueue.push(event);
    },
  };
}

function parseContentPayload(content: unknown): unknown {
  if (typeof content !== 'string') return content;
  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return content;
    }
  }
  return content;
}

function normalizeModelBase(modelId: string): string {
  const clean = modelId.trim().toLowerCase();
  const slashIdx = clean.lastIndexOf('/');
  const colonIdx = clean.indexOf(':');
  const sepIdx =
    slashIdx !== -1 && colonIdx !== -1
      ? Math.max(slashIdx, colonIdx)
      : Math.max(slashIdx, colonIdx);
  return sepIdx !== -1 ? clean.slice(sepIdx + 1) : clean;
}

/**
 * Checks whether a provider-reported model ID refers to the same logical model as a configured ID,
 * tolerating vendor prefixes (`openai/gpt-4o`) and dated/tier suffixes (`gpt-4o-2024-08-06`).
 */
export function matchesModelId(resolved: string, candidate: string): boolean {
  const fullA = resolved.trim().toLowerCase();
  const fullB = candidate.trim().toLowerCase();
  if (!fullA || !fullB) return false;
  if (fullA === fullB) return true;

  const baseA = normalizeModelBase(fullA);
  const baseB = normalizeModelBase(fullB);
  return (
    baseA === baseB ||
    baseA.startsWith(`${baseB}-`) ||
    baseA.startsWith(`${baseB}:`) ||
    baseB.startsWith(`${baseA}-`) ||
    baseB.startsWith(`${baseA}:`)
  );
}

/**
 * Enforces single-domain stage batching on model tool calls and tracks active/fallback model usage.
 */
export function createStageGateMiddleware(
  toolDomainMap: Map<string, string>,
  tracker?: AgentRunTracker,
  modelMeta?: { primaryModelId?: string; fallbackModelIds?: ReadonlyArray<string> }
): AnyAgentMiddleware {
  const initialModel = modelMeta?.primaryModelId ?? tracker?.activeModelUsed ?? '';

  return createMiddleware({
    name: 'AgentKitStageGate',
    wrapModelCall: async (request, handler) => {
      if (tracker) tracker.modelCallCount += 1;
      const response = await handler(request);
      if (!AIMessage.isInstance(response)) return response;

      if (tracker) {
        const meta = response.response_metadata as Record<string, unknown> | undefined;
        const resolvedModel =
          typeof meta?.model_name === 'string'
            ? meta.model_name
            : typeof meta?.model === 'string'
              ? meta.model
              : undefined;
        if (resolvedModel) {
          tracker.activeModelUsed = resolvedModel;
          const fallbacks = modelMeta?.fallbackModelIds;
          if (fallbacks) {
            if (
              fallbacks.length > 0 &&
              (fallbacks.some((fb) => matchesModelId(resolvedModel, fb)) ||
                (Boolean(initialModel) && !matchesModelId(resolvedModel, initialModel)))
            ) {
              tracker.usedFallback = true;
            }
          } else if (initialModel && !matchesModelId(resolvedModel, initialModel)) {
            tracker.usedFallback = true;
          }
        }
      }

      const calls = Array.isArray(response.tool_calls) ? response.tool_calls : [];
      if (tracker) tracker.currentTurnHasToolCalls = calls.length > 0;
      if (calls.length <= 1) return response;

      const { activeBatch, droppedCount } = selectSingleStageToolBatch(
        calls.map((tc, idx) => ({ id: tc.id || `call_${idx}`, name: tc.name })),
        toolDomainMap
      );
      if (droppedCount === 0) return response;

      const keptIds = new Set(activeBatch.map((item) => item.id));
      return new AIMessage({
        id: response.id,
        content: response.content,
        tool_calls: calls.filter((tc, idx) => keptIds.has(tc.id || `call_${idx}`)),
        additional_kwargs: response.additional_kwargs,
        response_metadata: response.response_metadata,
        usage_metadata: response.usage_metadata,
      });
    },
  });
}

function applyEnvelopeStatePatch(rawOutput: unknown, tracker: AgentRunTracker): void {
  if (!isToolExecutionEnvelope(rawOutput)) return;
  if (Array.isArray(rawOutput.statePatch?.todos)) {
    tracker.todos = rawOutput.statePatch.todos;
    tracker.emit({ step: 'todo', todos: tracker.todos });
  }
  if (Array.isArray(rawOutput.statePatch?.sessionMemory)) {
    tracker.emit({ step: 'memory', memory: rawOutput.statePatch.sessionMemory });
  }
}

/**
 * Intercepts tool invocations to trace execution, unwrap state patches, persist tool output artifacts,
 * guard LLM context limits, and emit real-time SSE events.
 */
export function createToolOutputMiddleware(params: ToolOutputMiddlewareParams): AnyAgentMiddleware {
  const { sessionId, effUserId, ports, tracker, onWarning } = params;
  const usedFilenames = new Set<string>(
    tracker.artifacts.map((a) => a.name).filter((name): name is string => Boolean(name))
  );
  const seenArtifactKeys = new Set<string>(tracker.artifacts.map((a) => `${a.kind}:${a.url}`));

  return createMiddleware({
    name: 'AgentKitToolOutput',
    wrapToolCall: async (request, handler) => {
      const { toolCall } = request;
      const toolCallId = toolCall.id || generateShortId('call');
      const toolName = toolCall.name;
      const parsedArgs: Record<string, unknown> =
        toolCall.args && typeof toolCall.args === 'object'
          ? (toolCall.args as Record<string, unknown>)
          : {};

      const existing = tracker.traces.find((t) => t.id === toolCallId);
      if (!existing) {
        tracker.traces.push({
          id: toolCallId,
          tool: toolName,
          input: parsedArgs,
          output: null,
          status: 'running',
        });
        tracker.emit({ step: 'action', tool: toolName, input: parsedArgs, id: toolCallId });
      }

      let result: Awaited<ReturnType<typeof handler>>;
      try {
        result = await handler(request);
      } catch (err) {
        if (isGraphInterrupt(err)) throw err;
        const errMessage = err instanceof Error ? err.message : String(err);
        completeToolTrace(tracker, toolCallId, toolName, { error: errMessage });
        throw err;
      }

      if (!ToolMessage.isInstance(result)) return result;

      const rawOutput = parseContentPayload(result.content);
      applyEnvelopeStatePatch(rawOutput, tracker);

      const { compactedOutput, llmString, artifacts } = await compactAndPublishToolOutput({
        toolName,
        rawOutput,
        sessionId,
        userId: effUserId,
        limits: { maxToolOutputChars: ports.config.maxToolOutputChars },
        artifactsPort: ports.artifacts,
        usedFilenames,
        onWarning:
          onWarning ??
          ((message, error) => {
            ports.logger?.warn(message, {
              component: 'output-compactor',
              tool: toolName,
              ...(error !== undefined ? { err: error } : {}),
            });
          }),
      });

      if (artifacts.length > 0) {
        for (const ref of artifacts) {
          const key = `${ref.kind}:${ref.url}`;
          if (!seenArtifactKeys.has(key)) {
            seenArtifactKeys.add(key);
            tracker.artifacts.push(ref);
          }
        }
        tracker.emit({ step: 'artifact', artifacts, tool: toolName, id: toolCallId });
      }

      completeToolTrace(tracker, toolCallId, toolName, compactedOutput);

      const chartTags = formatChartMarkdown(artifacts);
      const finalContent = chartTags ? `${llmString}\n\n${chartTags}` : llmString;

      const outMsg = new ToolMessage({
        id: result.id || `tool_${toolCallId}`,
        tool_call_id: toolCallId,
        name: toolName,
        content: finalContent,
        status: result.status,
      });
      const dict = outMsg.toDict();
      tracker.emit({
        step: 'lg_message',
        lg_message: [
          { ...dict.data, type: dict.type, id: outMsg.id || `tool_${toolCallId}` },
          { langgraph_node: 'tools' },
        ],
      });
      return outMsg;
    },
  });
}

/**
 * Deterministically rejects gated HITL tools when running in headless automation mode.
 */
export function createHeadlessRejectMiddleware(
  interruptOn: Record<string, InterruptOnConfig>
): AnyAgentMiddleware {
  return createMiddleware({
    name: 'AgentKitHeadlessReject',
    wrapToolCall: async (request, handler) => {
      const { toolCall } = request;
      if (!interruptOn[toolCall.name]) return handler(request);
      return new ToolMessage({
        tool_call_id: toolCall.id || generateShortId('call'),
        name: toolCall.name,
        content: JSON.stringify({
          rejected_by_user: true,
          tool: toolCall.name,
          note: 'Interactive HITL approval is unavailable in headless automation mode.',
        }),
      });
    },
  });
}
