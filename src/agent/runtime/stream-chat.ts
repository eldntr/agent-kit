import 'server-only';
import type { BaseMessage } from '@langchain/core/messages';
import { Command } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { generateShortId, type TodoItem } from '../../shared';
import type { ApprovalMode } from '../policy/approval-policy';
import type { AgentRuntimePorts } from '../ports';
import type { AgentEvent, AgentUsageSummary, ChatStreamPayload } from '../types';
import { prepareTurnAttachments } from './attachments';
import { buildTurnAgent, isToolAllowed } from './create-app-agent';
import { type AgentRunTracker, createRunTracker } from './middleware';
import { assembleLangChainMessages, buildSystemPromptSection } from './prompt-builder';
import {
  loadResumeSessionContext,
  loadTurnSessionContext,
  persistAssistantTurn,
} from './session-context';
import { createLangGraphStreamParser } from './stream-parser';

export { isToolAllowed };

const DEFAULT_USER_ID = 'default';

const RUNTIME_LIMITS = {
  MIN_RECURSION_LIMIT: 6,
  STEPS_PER_ITERATION: 2,
  RECURSION_BUFFER_STEPS: 2,
} as const;

const RUNTIME_MESSAGES = {
  subagentEmpty: '(Sub-agent completed without text output)',
  subagentErrorPrefix: 'Sub-agent error: ',
  toolRejectedDefault: 'Tool execution was rejected by user policy/approval.',
  clientAborted: 'Stopped by client request.',
} as const;

function* drainEvents(tracker: AgentRunTracker): Generator<AgentEvent, void, unknown> {
  while (tracker.eventQueue.length > 0) {
    const ev = tracker.eventQueue.shift();
    if (ev) yield ev;
  }
}

function isAbortSignalError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; message?: unknown };
  return (
    e.name === 'AbortError' ||
    e.name === 'APIUserAbortError' ||
    (typeof e.message === 'string' && e.message.toLowerCase().includes('aborted'))
  );
}

function resolveTurnOptions(payload: ChatStreamPayload, config: AgentRuntimePorts['config']) {
  const approvalMode: ApprovalMode =
    payload.approval_mode === 'off' ||
    payload.approval_mode === 'all' ||
    payload.approval_mode === 'side_effects'
      ? payload.approval_mode
      : config.defaultApprovalMode;
  const effTemp =
    typeof payload.temperature === 'number'
      ? Math.max(0, Math.min(config.maxTemperature, payload.temperature))
      : config.defaultTemperature;
  const maxIters =
    typeof payload.max_iterations === 'number' && payload.max_iterations >= 1
      ? Math.min(config.maxIterations, Math.trunc(payload.max_iterations))
      : config.maxIterations;
  const fallbackModels = Array.isArray(payload.fallback_models)
    ? payload.fallback_models
    : config.fallbackModels;

  return { approvalMode, effTemp, maxIters, fallbackModels };
}

function createSubagentRunner(params: {
  depth: number;
  effUserId: string;
  effModel: string;
  approvalMode: ApprovalMode;
  signal?: AbortSignal;
  ports: AgentRuntimePorts;
}) {
  const { depth, effUserId, effModel, approvalMode, signal, ports } = params;
  if (depth >= ports.config.subagentMaxDepth) return undefined;

  return async (sub: { task: string; context?: string; model?: string; skills?: string[] }) => {
    let answer = '';
    let subUsage: AgentUsageSummary | undefined;
    for await (const ev of streamAgentChat(
      {
        messages: [{ role: 'user', content: sub.task }],
        user_id: effUserId,
        extra_context: sub.context,
        model: sub.model || effModel,
        active_skills: sub.skills,
        approval_mode: approvalMode,
        max_iterations: ports.config.subagentMaxIterations,
        depth: depth + 1,
      },
      effUserId,
      signal,
      ports
    )) {
      if (ev.step === 'answer' && ev.delta) answer += ev.delta;
      else if (ev.step === 'usage' && ev.usage) subUsage = ev.usage;
      else if (ev.step === 'error' && ev.error && !answer)
        answer = `${RUNTIME_MESSAGES.subagentErrorPrefix}${ev.error}`;
    }
    return {
      answer: answer.trim() || RUNTIME_MESSAGES.subagentEmpty,
      model: subUsage?.model || sub.model || effModel,
      usage: subUsage,
    };
  };
}

interface PreparedTurnContext {
  sessionTodos: TodoItem[];
  effModel: string;
  hasMatchedSkills: boolean;
  systemPrompt?: string;
  turnMessages: BaseMessage[];
}

async function* prepareTurnContext(params: {
  payload: ChatStreamPayload;
  sessionId?: string;
  effUserId: string;
  defaultModel: string;
  isResume: boolean;
  ports: AgentRuntimePorts;
}): AsyncGenerator<AgentEvent, PreparedTurnContext, unknown> {
  const { payload, sessionId, effUserId, defaultModel, isResume, ports } = params;
  const initialModel = payload.model?.trim() || defaultModel;

  if (isResume) {
    const resumeCtx = await loadResumeSessionContext({
      sessionId,
      effUserId,
      effModelFallback: initialModel,
      ports,
    });
    return {
      sessionTodos: resumeCtx.sessionTodos,
      effModel: resumeCtx.effModel,
      hasMatchedSkills: false,
      systemPrompt: payload.system_prompt,
      turnMessages: [],
    };
  }

  const sessionCtx = yield* loadTurnSessionContext({
    payload,
    effUserId,
    effModelFallback: defaultModel,
    ports,
  });

  const { imageDataUrls, attachmentContextNote } = await prepareTurnAttachments({
    attachments: payload.attachments,
    sessionId,
    userId: effUserId,
    artifactsPort: ports.artifacts,
    maxPreviewChars: ports.config.maxToolOutputChars,
    onWarning: (message, error) => {
      ports.logger?.warn(message, {
        component: 'attachments',
        ...(error !== undefined ? { err: error } : {}),
      });
    },
  });

  const latestUserText =
    sessionCtx.history.length > 0
      ? sessionCtx.history[sessionCtx.history.length - 1].content || ''
      : '';
  const promptSection = await buildSystemPromptSection({
    systemPrompt: payload.system_prompt,
    customRules: payload.custom_rules,
    sessionMemory: sessionCtx.sessionMemory,
    userId: effUserId,
    attachmentContextNote,
    extraContext: payload.extra_context,
    latestUserText,
    activeSkills: payload.active_skills,
    ports,
  });

  const assembled = assembleLangChainMessages({
    basePrompt: promptSection.basePrompt,
    contextBlocks: promptSection.contextBlocks,
    history: sessionCtx.history,
    imageDataUrls,
  });

  return {
    sessionTodos: sessionCtx.sessionTodos,
    effModel: sessionCtx.sessionModel || defaultModel,
    hasMatchedSkills: promptSection.hasMatchedSkills,
    systemPrompt: assembled.systemPrompt,
    turnMessages: assembled.messages,
  };
}

async function buildStreamInput(params: {
  payload: ChatStreamPayload;
  isResume: boolean;
  sessionId?: string;
  threadId: string;
  turnMessages: BaseMessage[];
  checkpointer: BaseCheckpointSaver;
}): Promise<Command | { messages: BaseMessage[] }> {
  const { payload, isResume, sessionId, threadId, turnMessages, checkpointer } = params;
  if (isResume && payload.resume) {
    const resumeCmd = payload.resume.approved
      ? { type: 'approve' }
      : {
          type: 'reject',
          message: JSON.stringify({
            rejected_by_user: true,
            tool: payload.resume.tool || 'tool',
            note: payload.resume.note || RUNTIME_MESSAGES.toolRejectedDefault,
          }),
        };
    return new Command({ resume: resumeCmd });
  }

  const existingTuple = sessionId
    ? await checkpointer.getTuple({ configurable: { thread_id: threadId } }).catch(() => undefined)
    : undefined;
  const inputMsgs =
    existingTuple && turnMessages.length > 1
      ? [turnMessages[turnMessages.length - 1]]
      : turnMessages;
  return { messages: inputMsgs };
}

/**
 * Unified LangChain v1 + LangGraph runtime handling both normal turns and `Command({ resume })`.
 */
export async function* streamAgentChat(
  payload: ChatStreamPayload,
  headerUserId = DEFAULT_USER_ID,
  signal: AbortSignal | undefined,
  ports: AgentRuntimePorts
): AsyncGenerator<AgentEvent, void, unknown> {
  const startedAt = Date.now();
  const effUserId = (headerUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
  const sessionId = payload.session_id;
  const depth = typeof payload.depth === 'number' ? payload.depth : 0;
  const defaultModel = ports.llm.getDefaultModelId();
  const isResume = Boolean(payload.resume);

  const { sessionTodos, effModel, hasMatchedSkills, systemPrompt, turnMessages } =
    yield* prepareTurnContext({
      payload,
      sessionId,
      effUserId,
      defaultModel,
      isResume,
      ports,
    });

  const { approvalMode, effTemp, maxIters, fallbackModels } = resolveTurnOptions(
    payload,
    ports.config
  );
  const tracker = createRunTracker(effModel, sessionTodos);
  const threadId = sessionId || generateShortId('ephemeral');
  let pausedForApproval = false;
  let aborted = false;
  let hasError = false;
  let finalUsage: AgentUsageSummary | undefined;

  try {
    if (isResume && payload.resume) {
      yield {
        step: 'approval_resolved',
        approval_id: payload.resume.approval_id,
        tool: payload.resume.tool,
        approved: payload.resume.approved,
        note: payload.resume.note,
      };
    }

    const { configured, checkpointer, toolCount } = await buildTurnAgent({
      payload,
      sessionId,
      effUserId,
      effModel,
      effTemp,
      fallbackModels,
      approvalMode,
      depth,
      isResume,
      systemPrompt,
      signal,
      tracker,
      ports,
      runSubagent: createSubagentRunner({
        depth,
        effUserId,
        effModel,
        approvalMode,
        signal,
        ports,
      }),
    });

    const streamInput = await buildStreamInput({
      payload,
      isResume,
      sessionId,
      threadId,
      turnMessages,
      checkpointer,
    });

    const streamConfig = {
      configurable: { thread_id: threadId },
      recursionLimit: Math.max(
        RUNTIME_LIMITS.MIN_RECURSION_LIMIT,
        maxIters * RUNTIME_LIMITS.STEPS_PER_ITERATION + RUNTIME_LIMITS.RECURSION_BUFFER_STEPS
      ),
      streamMode: ['messages', 'updates'] as ['messages', 'updates'],
      signal,
    };
    const lgStream = (await configured.stream(streamInput, streamConfig)) as AsyncIterable<
      [string, unknown]
    >;

    let pendingApprovals: readonly AgentEvent[] = [];
    let promptTokens = 0;
    let completionTokens = 0;
    const parser = createLangGraphStreamParser(threadId);

    for await (const entry of lgStream) {
      if (signal?.aborted) break;
      yield* drainEvents(tracker);
      const parsed = parser.parseEntry(entry, tracker.modelCallCount);
      if (parsed.thoughts.length > 0) tracker.thoughts.push(...parsed.thoughts);
      if (parsed.answers.length > 0) tracker.answers.push(...parsed.answers);
      if (parsed.approvalEvents.length > 0) pendingApprovals = parsed.approvalEvents;
      promptTokens += parsed.promptTokens;
      completionTokens += parsed.completionTokens;
      for (const ev of parsed.events) yield ev;
      yield* drainEvents(tracker);
    }

    if (signal?.aborted) {
      aborted = true;
      yield { step: 'status', message: RUNTIME_MESSAGES.clientAborted };
      yield { step: 'done' };
      return;
    }

    yield* drainEvents(tracker);
    const tail = parser.flush();
    if (tail.thoughts.length > 0) tracker.thoughts.push(...tail.thoughts);
    if (tail.answers.length > 0) tracker.answers.push(...tail.answers);
    for (const ev of tail.events) yield ev;

    if (pendingApprovals.length > 0) {
      pausedForApproval = true;
      for (const ev of pendingApprovals) yield ev;
      yield { step: 'done' };
      return;
    }

    // Some reasoning models place the entire response inside <think> when a skill is matched
    // without invoking tools; surface it as the final answer so the user isn't left blank.
    if (
      tracker.modelCallCount <= 1 &&
      hasMatchedSkills &&
      toolCount > 0 &&
      !tracker.currentTurnHasToolCalls &&
      tracker.answers.length === 0 &&
      tracker.thoughts.length > 0
    ) {
      const fallback = tracker.thoughts.join('');
      tracker.thoughts.length = 0;
      tracker.answers.push(fallback);
      yield { step: 'answer', delta: fallback };
    }

    finalUsage = {
      model: tracker.activeModelUsed,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      duration_ms: Date.now() - startedAt,
      fallback_used: tracker.usedFallback,
    };
    yield { step: 'usage', usage: finalUsage };
    yield { step: 'done' };
  } catch (err: unknown) {
    if (isAbortSignalError(err) || signal?.aborted) {
      aborted = true;
      yield { step: 'status', message: RUNTIME_MESSAGES.clientAborted };
      yield { step: 'done' };
      return;
    }
    hasError = true;
    yield* drainEvents(tracker);
    const message = err instanceof Error ? err.message : String(err);
    yield { step: 'error', error: message };
  } finally {
    if (!pausedForApproval && !aborted && !hasError) {
      await persistAssistantTurn({ sessionId, depth, effUserId, tracker, finalUsage, ports });
    }
  }
}
