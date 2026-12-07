import 'server-only';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { Command, type Interrupt, MemorySaver } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { generateShortId, type TodoItem } from '../../shared';
import type { ApprovalMode } from '../policy/approval-policy';
import type { AgentRuntimePorts, McpToolDescriptor } from '../ports';
import { buildSessionAndBuiltinTools, toLangChainTools } from '../tools';
import type { AgentEvent, AgentUsageSummary, ChatStreamPayload } from '../types';
import { prepareTurnAttachments } from './attachments';
import { buildInterruptOnMap, createAppAgent } from './create-app-agent';
import { type AgentRunTracker, createRunTracker } from './middleware';
import { assembleLangChainMessages, buildSystemPromptSection } from './prompt-builder';
import {
  loadResumeSessionContext,
  loadTurnSessionContext,
  persistAssistantTurn,
} from './session-context';
import {
  createThinkSplitter,
  extractChunkParts,
  extractUpdateTokens,
  isInternalMiddlewareNode,
  toApprovalRequiredEvent,
} from './stream-parser';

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

let fallbackMemorySaver: MemorySaver | undefined;

function getFallbackMemorySaver(): MemorySaver {
  fallbackMemorySaver ??= new MemorySaver();
  return fallbackMemorySaver;
}

function* drainEvents(tracker: AgentRunTracker): Generator<AgentEvent, void, unknown> {
  while (tracker.eventQueue.length > 0) {
    const ev = tracker.eventQueue.shift();
    if (ev) yield ev;
  }
}

function* emitSplitParts(
  split: { thoughts: string[]; answers: string[] },
  tracker: AgentRunTracker
): Generator<AgentEvent, void, unknown> {
  for (const th of split.thoughts) {
    tracker.thoughts.push(th);
    yield { step: 'thought', content: th };
  }
  for (const ans of split.answers) {
    tracker.answers.push(ans);
    yield { step: 'answer', delta: ans };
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

export function isToolAllowed(toolName: string, allowlist?: ReadonlyArray<string>): boolean {
  if (!Array.isArray(allowlist) || allowlist.length === 0) return true;
  const target = toolName.trim().toLowerCase();
  return allowlist.some((raw) => {
    const p = String(raw || '')
      .trim()
      .toLowerCase();
    if (!p) return false;
    if (p === '*' || p === target) return true;
    if (p.endsWith(':*')) {
      const ns = p.slice(0, -2);
      return target.startsWith(`${ns}_`) || target.startsWith(`${ns}:`);
    }
    return false;
  });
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

async function buildTurnAgent(params: {
  payload: ChatStreamPayload;
  sessionId?: string;
  effUserId: string;
  effModel: string;
  effTemp: number;
  fallbackModels: ReadonlyArray<string>;
  approvalMode: ApprovalMode;
  depth: number;
  isResume: boolean;
  systemPrompt?: string;
  signal?: AbortSignal;
  tracker: AgentRunTracker;
  ports: AgentRuntimePorts;
}) {
  const {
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
  } = params;

  const subagentRunner = createSubagentRunner({
    depth,
    effUserId,
    effModel,
    approvalMode,
    signal,
    ports,
  });

  const allowedTools = payload.allowed_tools?.length ? payload.allowed_tools : undefined;
  const localTools = buildSessionAndBuiltinTools(sessionId, effUserId, ports, {
    depth,
    signal,
    model: effModel,
    approvalMode,
    ports,
    runSubagent: subagentRunner,
  }).filter((t) => isToolAllowed(t.name, allowedTools));

  const mcpRaw = await ports.mcp.getSystemTools();
  const customMcp = payload.custom_mcps?.length
    ? await ports.mcp.loadCustomTools(payload.custom_mcps)
    : [];
  const mcpTools: McpToolDescriptor[] = [...mcpRaw, ...customMcp].filter((mt) =>
    isToolAllowed(mt.prefixedName, allowedTools)
  );

  const { tools, metadataByName, toolDomainMap } = toLangChainTools({
    localTools,
    mcpTools,
    builtInToolOverrides: ports.config.tools,
    ports,
    signal,
  });

  const primaryModel = ports.llm.createChatModel({
    model: effModel,
    temperature: effTemp,
    maxRetries: ports.config.maxRetries,
    streaming: true,
  });
  const fallbackInstances = fallbackModels
    .map((m) => m.trim())
    .filter((m) => m && m !== effModel)
    .map((m) =>
      ports.llm.createChatModel({
        model: m,
        temperature: effTemp,
        maxRetries: ports.config.maxRetries,
        streaming: true,
      })
    );

  let checkpointer: BaseCheckpointSaver;
  if (ports.checkpointer) {
    checkpointer = await ports.checkpointer.getSaver();
  } else {
    if (isResume) {
      ports.logger?.warn(
        'Resuming HITL turn without a persistent checkpointer; falling back to in-process MemorySaver.',
        { sessionId }
      );
    }
    checkpointer = getFallbackMemorySaver();
  }

  const interruptOn = buildInterruptOnMap(
    metadataByName,
    approvalMode,
    ports.config.approvalPolicy
  );

  const serviceName = ports.config.serviceName || 'agent-kit';

  const configured = createAppAgent({
    model: primaryModel,
    fallbackModels: fallbackInstances,
    primaryModelId: effModel,
    fallbackModelIds: fallbackModels,
    tools,
    systemPrompt,
    checkpointer,
    signal,
    headless: payload.headless === true,
    interruptOn,
    toolDomainMap,
    sessionId,
    userId: effUserId,
    tracker,
    ports,
  }).withConfig({
    runName:
      depth > 0
        ? `${serviceName}-subagent`
        : isResume
          ? `${serviceName}-resume`
          : `${serviceName}-turn`,
    tags: [serviceName, `approval:${approvalMode}`, `depth:${depth}`],
    metadata: {
      user_id: effUserId,
      session_id: sessionId || 'ephemeral',
      model: effModel,
      depth,
    },
  });

  return { configured, checkpointer, toolCount: tools.length };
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

    let interrupted: Interrupt[] | null = null;
    let promptTokens = 0;
    let completionTokens = 0;
    const thinkSplitter = createThinkSplitter();

    for await (const entry of lgStream) {
      if (signal?.aborted) break;
      yield* drainEvents(tracker);
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const [mode, chunk] = entry;

      if (mode === 'messages' && Array.isArray(chunk)) {
        const [rawMsg, meta] = chunk as [unknown, Record<string, unknown> | undefined];
        if (!AIMessageChunk.isInstance(rawMsg) && !AIMessage.isInstance(rawMsg)) continue;
        if (isInternalMiddlewareNode(meta)) continue;
        const dict = rawMsg.toDict();
        const msgId = rawMsg.id || `ai_${threadId}_${tracker.modelCallCount}`;
        yield {
          step: 'lg_message',
          lg_message: [{ ...dict.data, type: dict.type, id: msgId }, meta || {}],
        };
        const { text, thinking } = extractChunkParts(rawMsg);
        for (const th of thinking) {
          if (th) {
            tracker.thoughts.push(th);
            yield { step: 'thought', content: th };
          }
        }
        if (text) {
          yield* emitSplitParts(thinkSplitter.push(text), tracker);
        }
      } else if (mode === 'updates' && chunk && typeof chunk === 'object') {
        const updates = chunk as Record<string, unknown>;
        if (Array.isArray(updates.__interrupt__) && updates.__interrupt__.length > 0) {
          interrupted = updates.__interrupt__ as Interrupt[];
        }
        const tokens = extractUpdateTokens(updates);
        promptTokens += tokens.promptTokens;
        completionTokens += tokens.completionTokens;
      }

      yield* drainEvents(tracker);
    }

    yield* drainEvents(tracker);
    yield* emitSplitParts(thinkSplitter.flush(), tracker);

    if (signal?.aborted) {
      aborted = true;
      yield { step: 'status', message: RUNTIME_MESSAGES.clientAborted };
      yield { step: 'done' };
      return;
    }

    if (interrupted?.length) {
      pausedForApproval = true;
      yield* drainEvents(tracker);
      for (const intr of interrupted) {
        yield toApprovalRequiredEvent(intr);
      }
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
    yield* drainEvents(tracker);
    if (isAbortSignalError(err) || signal?.aborted) {
      aborted = true;
      yield { step: 'status', message: RUNTIME_MESSAGES.clientAborted };
      yield { step: 'done' };
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    yield { step: 'error', error: message };
  } finally {
    if (!pausedForApproval && !aborted) {
      await persistAssistantTurn({ sessionId, depth, effUserId, tracker, finalUsage, ports });
    }
  }
}
