/**
 * Decision Agent Orchestrator
 * Pure domain ReAct / TAO Multi-Step Streaming engine powered exclusively by `AgentRuntimePorts`.
 */
import type OpenAI from 'openai';
import { compactConversationHistory } from '../context/history-compactor';
import { assembleOpenAIMessages, buildSystemPromptSection } from '../context/prompt-builder';
import type { ApprovalMode } from '../policy/approval-policy';
import { getToolDomain, selectSingleStageToolBatch } from '../policy/stage-gate';
import type { AgentRuntimePorts, McpToolDescriptor } from '../ports';
import { buildSessionAndBuiltinTools, type AgentToolDefinition } from '../tools';
import type { AgentEvent, AgentUsageSummary, ChatStreamPayload } from '../types';
import { prepareTurnAttachments } from './attachments';
import { BlockAccumulator } from './block-accumulator';
import { loadTurnSessionContext, persistAssistantTurn } from './session-context';
import { consumeLlmStreamTurn } from './stream-turn';
import { executeToolBatch } from './tool-executor';

function isAbortSignalError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; message?: unknown };
  if (e.name === 'AbortError' || e.name === 'APIUserAbortError') return true;
  return typeof e.message === 'string' && e.message.toLowerCase().includes('aborted');
}

/**
 * Checks whether a tool name satisfies an optional allowlist (exact match or `<prefix>:*`).
 */
export function isToolAllowed(toolName: string, allowlist?: ReadonlyArray<string>): boolean {
  if (!Array.isArray(allowlist) || allowlist.length === 0) {
    return true;
  }
  const normalizedTarget = toolName.trim().toLowerCase();
  for (const rawPattern of allowlist) {
    const pattern = String(rawPattern || '')
      .trim()
      .toLowerCase();
    if (!pattern) continue;
    if (pattern === '*' || pattern === normalizedTarget) return true;
    if (pattern.endsWith(':*')) {
      const ns = pattern.slice(0, -2);
      if (normalizedTarget.startsWith(`${ns}_`) || normalizedTarget.startsWith(`${ns}:`)) {
        return true;
      }
    }
  }
  return false;
}

export async function* streamAgentChat(
  payload: ChatStreamPayload,
  headerUserId = 'default',
  signal: AbortSignal | undefined,
  ports: AgentRuntimePorts
): AsyncGenerator<AgentEvent, void, unknown> {
  const startedAt = Date.now();
  const effUserId = (headerUserId || 'default').trim() || 'default';
  const sessionId = payload.session_id;
  const depth = typeof payload.depth === 'number' ? payload.depth : 0;

  const accumulator = new BlockAccumulator();
  const defaultModel = ports.llm.getDefaultModelId();

  // 1. Load session history, working memory, persisted model & persist incoming turn
  const sessionCtx = yield* loadTurnSessionContext({
    payload,
    effUserId,
    effModelFallback: defaultModel,
    accumulator,
    ports,
  });
  let history = sessionCtx.history;
  const effModel = sessionCtx.sessionModel || defaultModel;

  const approvalMode: ApprovalMode =
    payload.approval_mode === 'off' ||
    payload.approval_mode === 'all' ||
    payload.approval_mode === 'side_effects'
      ? payload.approval_mode
      : ports.config.defaultApprovalMode;

  // 2. Process uploaded attachments & token-aware context auto-compaction
  const { imageDataUrls, attachmentContextNote } = await prepareTurnAttachments({
    attachments: payload.attachments,
    sessionId,
    userId: effUserId,
    artifactsPort: ports.artifacts,
  });

  const compactResult = await compactConversationHistory({
    summarize: ports.llm.completeOnce
      ? (promptMessages) =>
          ports.llm.completeOnce!({
            model: effModel,
            messages: promptMessages,
            temperature: 0.1,
            maxTokens: 700,
            signal,
          })
      : undefined,
    model: effModel,
    history,
    maxContextTokens: ports.config.maxContextTokens,
    keepRecentMessages: ports.config.compactKeepRecent,
    signal,
  });
  history = compactResult.history;
  if (compactResult.compacted) {
    yield {
      step: 'status',
      message: `Auto-compacted earlier context (${compactResult.tokensBefore} -> ${compactResult.tokensAfter} est. tokens)`,
    };
  }

  // 3. Build System Prompt + Session Memory + Long-Term User Memory + Matched Skills
  const latestUserText = history.length > 0 ? history[history.length - 1].content || '' : '';
  const { basePrompt, contextBlocks, hasMatchedSkills } = await buildSystemPromptSection({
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

  // 4. Gather Session Tools (with bounded sub-agent runner) + MCP Tools
  const subagentRunner =
    depth === 0
      ? async (subParams: {
          task: string;
          context?: string;
          model?: string;
          skills?: string[];
        }) => {
          let answer = '';
          let subUsage: AgentUsageSummary | undefined;
          const subStream = streamAgentChat(
            {
              messages: [{ role: 'user', content: subParams.task }],
              user_id: effUserId,
              extra_context: subParams.context,
              model: subParams.model || effModel,
              active_skills: subParams.skills,
              approval_mode: approvalMode,
              max_iterations: 8,
              depth: 1,
            },
            effUserId,
            signal,
            ports
          );
          for await (const ev of subStream) {
            if (ev.step === 'answer' && ev.delta) {
              answer += ev.delta;
            } else if (ev.step === 'usage' && ev.usage) {
              subUsage = ev.usage;
            } else if (ev.step === 'error' && ev.error && !answer) {
              answer = `Sub-agent error: ${ev.error}`;
            }
          }
          return {
            answer: answer.trim() || '(Sub-agent completed without text output)',
            model: subUsage?.model || subParams.model || effModel,
            usage: subUsage,
          };
        }
      : undefined;

  const allowedTools =
    Array.isArray(payload.allowed_tools) && payload.allowed_tools.length > 0
      ? payload.allowed_tools
      : undefined;

  const localTools = buildSessionAndBuiltinTools(sessionId, effUserId, ports, {
    depth,
    signal,
    model: effModel,
    approvalMode,
    ports,
    runSubagent: subagentRunner,
  }).filter((t) => isToolAllowed(t.name, allowedTools));
  const localToolMap = new Map<string, AgentToolDefinition>();
  const toolDomainMap = new Map<string, string>();
  for (const t of localTools) {
    localToolMap.set(t.name, t);
    if (t.domain) {
      toolDomainMap.set(t.name.toLowerCase(), t.domain);
    }
  }

  const mcpTools = await ports.mcp.getSystemTools();
  const customMcpTools =
    Array.isArray(payload.custom_mcps) && payload.custom_mcps.length > 0
      ? await ports.mcp.loadCustomTools(payload.custom_mcps)
      : [];

  const mcpToolMap = new Map<string, McpToolDescriptor>();
  for (const mt of [...mcpTools, ...customMcpTools]) {
    if (isToolAllowed(mt.prefixedName, allowedTools)) {
      mcpToolMap.set(mt.prefixedName, mt);
    }
  }

  const openAiTools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
    ...localTools.map((t) => ({
      type: 'function' as const,
      function: { name: t.name, description: t.description, parameters: t.parameters },
    })),
    ...[...mcpToolMap.values()].map((mt) => ({
      type: 'function' as const,
      function: { name: mt.prefixedName, description: mt.description, parameters: mt.inputSchema },
    })),
  ];

  // 5. Assemble OpenAI messages array & execution bounds
  const llmMessages = assembleOpenAIMessages({
    basePrompt,
    contextBlocks,
    history,
    imageDataUrls,
  });

  const effTemp =
    typeof payload.temperature === 'number'
      ? Math.max(0, Math.min(1.5, payload.temperature))
      : ports.config.defaultTemperature;
  const maxIters =
    typeof payload.max_iterations === 'number' && payload.max_iterations >= 1
      ? Math.min(ports.config.maxIterations, Math.trunc(payload.max_iterations))
      : ports.config.maxIterations;
  const fallbackModels = Array.isArray(payload.fallback_models)
    ? payload.fallback_models
    : ports.config.fallbackModels;

  const builtInToolOverrides = ports.config.tools;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let activeModelUsed = effModel;
  let usedFallback = false;
  let finalUsage: AgentUsageSummary | undefined;

  // 6. Resilient Multi-Step ReAct Loop with HITL & Usage Accounting
  try {
    for (let iter = 0; iter < maxIters; iter++) {
      if (signal?.aborted) break;

      const statusNotices: string[] = [];
      const { stream, modelUsed, fallbackUsed } = await ports.llm.streamCompletion({
        model: effModel,
        fallbackModels,
        messages: llmMessages,
        tools: openAiTools,
        temperature: effTemp,
        signal,
        maxRetries: ports.config.maxRetries,
        baseDelayMs: ports.config.retryBaseDelayMs,
        onStatus: (msg) => {
          statusNotices.push(msg);
        },
      });

      activeModelUsed = modelUsed;
      if (fallbackUsed) usedFallback = true;
      for (const note of statusNotices) {
        yield { step: 'status', message: note };
      }

      const routeInitialSkillPlanToThought =
        iter === 0 && hasMatchedSkills && openAiTools.length > 0;

      const turnResult = yield* consumeLlmStreamTurn({
        stream,
        accumulator,
        routeInitialSkillPlanToThought,
        signal,
      });
      totalPromptTokens += turnResult.promptTokens;
      totalCompletionTokens += turnResult.completionTokens;

      if (signal?.aborted) break;

      if (turnResult.rawToolCalls.length === 0) {
        if (
          iter === 0 &&
          routeInitialSkillPlanToThought &&
          accumulator.collectedAnswer.length === 0 &&
          accumulator.collectedThoughts.length > 0
        ) {
          const fallback = accumulator.fallbackThoughtToAnswer();
          yield { step: 'answer', delta: fallback };
        }
        break;
      }

      const { activeBatch: toolCalls } = selectSingleStageToolBatch(
        turnResult.rawToolCalls,
        toolDomainMap
      );
      const currentDomain = getToolDomain(toolCalls[0].name, toolDomainMap);

      llmMessages.push({
        role: 'assistant',
        content: turnResult.assistantText || null,
        tool_calls: toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments || '{}' },
        })),
      });

      yield* executeToolBatch({
        toolCalls,
        currentDomain,
        sessionId,
        effUserId,
        approvalMode,
        headless: payload.headless === true,
        builtInToolOverrides,
        localToolMap,
        mcpToolMap,
        accumulator,
        llmMessages,
        signal,
        ports,
      });
    }

    if (accumulator.collectedTodos.length > 0 && !signal?.aborted) {
      accumulator.collectedTodos = accumulator.collectedTodos.map((t) => ({
        ...t,
        status: 'completed',
      }));
      if (sessionId) {
        await ports.sessions.updateTodos(sessionId, accumulator.collectedTodos);
      }
      yield { step: 'todo', todos: accumulator.collectedTodos };
    }

    finalUsage = {
      model: activeModelUsed,
      prompt_tokens: totalPromptTokens,
      completion_tokens: totalCompletionTokens,
      total_tokens: totalPromptTokens + totalCompletionTokens,
      duration_ms: Date.now() - startedAt,
      fallback_used: usedFallback,
    };
    yield { step: 'usage', usage: finalUsage };
    yield { step: 'done' };
  } catch (err: any) {
    if (isAbortSignalError(err) || signal?.aborted) {
      yield { step: 'status', message: 'Stopped by client request.' };
      yield { step: 'done' };
      return;
    }
    yield { step: 'error', error: err?.message || String(err) };
  } finally {
    await persistAssistantTurn({
      sessionId,
      depth,
      effUserId,
      accumulator,
      finalUsage,
      ports,
    });
  }
}
