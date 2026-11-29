/**
 * Decision Agent Orchestrator
 * Implements ReAct / TAO Multi-Step Streaming with:
 * - Server-side AbortSignal cancellation
 * - Retry + fallback model resilience
 * - Configurable Human-in-the-Loop (HITL) approval gate
 * - Token-aware auto-compaction & cross-session user memory
 * - Multimodal attachments + bounded single-level sub-agent delegation
 * - Token usage & cost observability
 */
import OpenAI from 'openai';
import { getBuiltInToolsConfig } from '../../system/config/app-manifest';
import { appConfig } from '../../system/config/env';
import { ChatSessionRepository } from '../../system/db/chat-repo';
import {
  createPendingApproval,
  doesToolRequireApproval,
  type ApprovalMode,
} from '../approval';
import {
  createOpenAIClient,
  createStreamWithRetryAndFallback,
  isAbortError,
} from '../client';
import { compactConversationHistory } from '../compactor';
import {
  executeMcpToolCall,
  getSystemMcpTools,
  loadMcpToolsFromServers,
  type MCPToolEntry,
} from '../mcp/client-manager';
import { compactAndGuardToolOutput } from '../mcp/compactor';
import {
  buildSessionAndBuiltinTools,
  type AgentToolDefinition,
} from '../tools';
import {
  DEFAULT_TITLES,
  type AgentEvent,
  type AgentUsageSummary,
  type ChatStreamPayload,
} from '../types';
import { prepareTurnAttachments } from './attachments';
import { BlockAccumulator } from './block-accumulator';
import {
  assembleOpenAIMessages,
  buildStageReminder,
  buildSystemPromptSection,
} from './prompt-builder';
import { getToolDomain, selectSingleStageToolBatch } from './stage-gate';
import { StreamTagParser } from './stream-parser';

export async function* streamAgentChat(
  payload: ChatStreamPayload,
  headerUserId = 'default',
  signal?: AbortSignal
): AsyncGenerator<AgentEvent, void, unknown> {
  const startedAt = Date.now();
  const effUserId =
    (payload.user_id || headerUserId || 'default').trim() || 'default';
  const sessionId = payload.session_id;
  const depth = typeof payload.depth === 'number' ? payload.depth : 0;

  const accumulator = new BlockAccumulator();

  // 1. Prepare conversation history (load from MongoDB if only latest message sent)
  const incoming = Array.isArray(payload.messages) ? payload.messages : [];
  let history = incoming.slice(-appConfig.agent.maxContextMessages);

  if (sessionId && incoming.length <= 1) {
    const stored = await ChatSessionRepository.getMessages(sessionId);
    if (stored.length > 0) {
      const prior = stored
        .filter((m) => m.content)
        .map((m) => ({ role: m.role, content: m.content }));
      history = [...prior, ...incoming].slice(
        -appConfig.agent.maxContextMessages * 2
      );
    }
  }

  // 2. Load session working memory, persisted model & existing todos
  let sessionMemory: string[] = [];
  let sessionModel: string | undefined;
  let sessionExistsInDb = false;
  if (sessionId) {
    const sessionRec = await ChatSessionRepository.getSession(sessionId);
    if (sessionRec) {
      sessionExistsInDb = true;
      if (sessionRec.memory) {
        sessionMemory = [...sessionRec.memory];
      }
      if (sessionRec.todos) {
        accumulator.collectedTodos = [...sessionRec.todos];
      }
      if (typeof sessionRec.model === 'string' && sessionRec.model.trim()) {
        sessionModel = sessionRec.model.trim();
      }
    }
  }

  const requestedModel =
    payload.model?.trim() || sessionModel?.trim() || undefined;
  const { model: defaultModel, client } = createOpenAIClient();
  const effModel = requestedModel || defaultModel;
  const shouldPersistSessionModel = Boolean(
    sessionId && (payload.model?.trim() || !sessionModel)
  );
  const approvalMode: ApprovalMode =
    payload.approval_mode === 'off' ||
    payload.approval_mode === 'all' ||
    payload.approval_mode === 'side_effects'
      ? payload.approval_mode
      : appConfig.agent.defaultApprovalMode;

  // 3. Persist incoming user turn and auto-title new sessions
  let persistedTurn = false;
  if (
    sessionId &&
    incoming.length > 0 &&
    incoming[incoming.length - 1].role === 'user'
  ) {
    try {
      const userText = incoming[incoming.length - 1].content;
      const session = await ChatSessionRepository.ensureSession(
        sessionId,
        'New chat',
        effUserId,
        shouldPersistSessionModel ? { model: effModel } : undefined
      );
      persistedTurn = true;
      await ChatSessionRepository.addMessage({
        session_id: sessionId,
        user_id: effUserId,
        role: 'user',
        content: userText,
      });

      if (DEFAULT_TITLES.has(session.title)) {
        const cleanTitle = userText.trim().replace(/\n/g, ' ').slice(0, 40);
        if (cleanTitle) {
          await ChatSessionRepository.updateSessionTitle(sessionId, cleanTitle);
          yield {
            step: 'session_meta',
            session_id: sessionId,
            title: cleanTitle,
          };
        }
      }
    } catch (err) {
      console.warn('Failed to persist user message:', err);
    }
  }

  if (
    !persistedTurn &&
    sessionId &&
    sessionExistsInDb &&
    shouldPersistSessionModel
  ) {
    await ChatSessionRepository.updateSession(sessionId, {
      model: effModel,
    }).catch((err) => console.warn('Failed to persist session model:', err));
  }

  // 4. Process uploaded attachments & token-aware context auto-compaction
  const { imageDataUrls, attachmentContextNote } = await prepareTurnAttachments({
    attachments: payload.attachments,
    sessionId,
    userId: effUserId,
  });

  const compactResult = await compactConversationHistory({
    client,
    model: effModel,
    history,
    maxContextTokens: appConfig.agent.maxContextTokens,
    keepRecentMessages: appConfig.agent.compactKeepRecent,
    signal,
  });
  history = compactResult.history;
  if (compactResult.compacted) {
    yield {
      step: 'status',
      message: `Auto-compacted earlier context (${compactResult.tokensBefore} -> ${compactResult.tokensAfter} est. tokens)`,
    };
  }

  // 5. Build System Prompt + Session Memory + Long-Term User Memory + Matched Skills
  const latestUserText =
    history.length > 0 ? history[history.length - 1].content || '' : '';
  const { basePrompt, contextBlocks, hasMatchedSkills } =
    await buildSystemPromptSection({
      systemPrompt: payload.system_prompt,
      customRules: payload.custom_rules,
      sessionMemory,
      userId: effUserId,
      attachmentContextNote,
      extraContext: payload.extra_context,
      latestUserText,
      activeSkills: payload.active_skills,
    });

  // 6. Gather Session Tools (with bounded sub-agent runner) + MCP Tools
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
            signal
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
            answer:
              answer.trim() || '(Sub-agent completed without text output)',
            model: subUsage?.model || subParams.model || effModel,
            usage: subUsage,
          };
        }
      : undefined;

  const localTools = buildSessionAndBuiltinTools(sessionId, effUserId, {
    depth,
    signal,
    model: effModel,
    approvalMode,
    runSubagent: subagentRunner,
  });
  const localToolMap = new Map<string, AgentToolDefinition>();
  for (const t of localTools) {
    localToolMap.set(t.name, t);
  }

  const mcpTools = await getSystemMcpTools();
  const customMcpTools =
    Array.isArray(payload.custom_mcps) && payload.custom_mcps.length > 0
      ? await loadMcpToolsFromServers(payload.custom_mcps)
      : [];

  const mcpToolMap = new Map<string, MCPToolEntry>();
  for (const mt of [...mcpTools, ...customMcpTools]) {
    mcpToolMap.set(mt.prefixedName, mt);
  }

  const openAiTools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
    ...localTools.map((t) => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    })),
    ...[...mcpToolMap.values()].map((mt) => ({
      type: 'function' as const,
      function: {
        name: mt.prefixedName,
        description: mt.description,
        parameters: mt.inputSchema,
      },
    })),
  ];

  // 7. Assemble OpenAI messages array (supporting multimodal images on final user turn)
  const llmMessages = assembleOpenAIMessages({
    basePrompt,
    contextBlocks,
    history,
    imageDataUrls,
  });

  const effTemp =
    typeof payload.temperature === 'number'
      ? Math.max(0, Math.min(1.5, payload.temperature))
      : appConfig.agent.defaultTemperature;
  const maxIters =
    typeof payload.max_iterations === 'number' && payload.max_iterations >= 1
      ? Math.min(appConfig.agent.maxIterations, Math.trunc(payload.max_iterations))
      : appConfig.agent.maxIterations;
  const fallbackModels = Array.isArray(payload.fallback_models)
    ? payload.fallback_models
    : appConfig.llm.fallbackModels;

  const builtInToolOverrides = getBuiltInToolsConfig();
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let activeModelUsed = effModel;
  let usedFallback = false;
  let finalUsage: AgentUsageSummary | undefined;

  // 8. Resilient Multi-Step ReAct Loop with HITL & Usage Accounting
  try {
    for (let iter = 0; iter < maxIters; iter++) {
      if (signal?.aborted) break;

      const statusNotices: string[] = [];
      const { stream, modelUsed, fallbackUsed } =
        await createStreamWithRetryAndFallback({
          client,
          primaryModel: effModel,
          fallbackModels,
          messages: llmMessages,
          tools: openAiTools,
          temperature: effTemp,
          signal,
          maxRetries: appConfig.llm.maxRetries,
          baseDelayMs: appConfig.llm.retryBaseDelayMs,
          onStatus: (msg) => {
            statusNotices.push(msg);
          },
        });

      activeModelUsed = modelUsed;
      if (fallbackUsed) usedFallback = true;
      for (const note of statusNotices) {
        yield { step: 'status', message: note };
      }

      const parser = new StreamTagParser();
      let assistantText = '';
      const toolCallsMap = new Map<
        number,
        { id: string; name: string; arguments: string }
      >();

      const routeInitialSkillPlanToThought =
        iter === 0 && hasMatchedSkills && openAiTools.length > 0;

      for await (const chunk of stream) {
        if (signal?.aborted) break;

        if (chunk.usage) {
          totalPromptTokens += chunk.usage.prompt_tokens || 0;
          totalCompletionTokens += chunk.usage.completion_tokens || 0;
        }

        const delta = chunk.choices?.[0]?.delta as any;
        if (!delta) continue;

        const reasoning = delta.reasoning_content || delta.reasoning;
        if (reasoning) {
          const cleanR = String(reasoning).replace(/<\/?think>/gi, '');
          if (cleanR) {
            accumulator.appendThought(cleanR);
            yield { step: 'thought', content: cleanR };
          }
        }

        const rawContent: string = delta.content || '';
        if (rawContent) {
          assistantText += rawContent;
          const parsed = parser.feed(rawContent, routeInitialSkillPlanToThought);

          for (const th of parsed.thoughts) {
            accumulator.appendThought(th);
            yield { step: 'thought', content: th };
          }
          for (const ans of parsed.answers) {
            accumulator.appendTextBlock(ans);
            yield { step: 'answer', delta: ans };
          }
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            const existing = toolCallsMap.get(idx) || {
              id: tc.id || `call_${idx}_${Date.now()}`,
              name: '',
              arguments: '',
            };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name += tc.function.name;
            if (tc.function?.arguments) {
              existing.arguments += tc.function.arguments;
            }
            toolCallsMap.set(idx, existing);
          }
        }
      }

      if (signal?.aborted) break;

      const flushed = parser.flush(routeInitialSkillPlanToThought);
      for (const th of flushed.thoughts) {
        accumulator.appendThought(th);
        yield { step: 'thought', content: th };
      }
      for (const ans of flushed.answers) {
        accumulator.appendTextBlock(ans);
        yield { step: 'answer', delta: ans };
      }

      const rawToolCalls = [...toolCallsMap.values()].filter((tc) => tc.name);
      if (rawToolCalls.length === 0) {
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

      const { activeBatch: toolCalls } = selectSingleStageToolBatch(rawToolCalls);
      const currentDomain = getToolDomain(toolCalls[0].name);

      llmMessages.push({
        role: 'assistant',
        content: assistantText || null,
        tool_calls: toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.name,
            arguments: tc.arguments || '{}',
          },
        })),
      });

      for (let tIdx = 0; tIdx < toolCalls.length; tIdx++) {
        if (signal?.aborted) break;

        const tc = toolCalls[tIdx];
        const isLastInBatch = tIdx === toolCalls.length - 1;
        let parsedArgs: Record<string, any> = {};
        try {
          parsedArgs = tc.arguments ? JSON.parse(tc.arguments) : {};
        } catch {
          parsedArgs = { raw: tc.arguments };
        }

        const traceObj = {
          id: tc.id,
          tool: tc.name,
          input: parsedArgs,
          output: null as any,
          status: 'running' as const,
        };
        accumulator.appendToolAction(traceObj);

        yield {
          step: 'action',
          tool: tc.name,
          input: parsedArgs,
          id: tc.id,
        };

        if (
          tc.name !== 'manage_todos' &&
          accumulator.collectedTodos.length > 0 &&
          tIdx === 0
        ) {
          const runningIdx = accumulator.collectedTodos.findIndex(
            (t) => t.status === 'in_progress'
          );
          if (runningIdx !== -1) {
            accumulator.collectedTodos[runningIdx].status = 'completed';
          }
          const pendingIdx = accumulator.collectedTodos.findIndex(
            (t) => !t.status || t.status === 'pending'
          );
          if (pendingIdx !== -1) {
            accumulator.collectedTodos[pendingIdx].status = 'in_progress';
          }
          if (sessionId) {
            await ChatSessionRepository.updateTodos(
              sessionId,
              accumulator.collectedTodos
            );
          }
          yield { step: 'todo', todos: [...accumulator.collectedTodos] };
        }

        // Configurable Human-in-the-Loop (HITL) Approval Gate
        let rejectedOutput: string | null = null;
        const needsApproval = doesToolRequireApproval({
          toolName: tc.name,
          mode: approvalMode,
          explicitRequiresApproval:
            builtInToolOverrides[tc.name]?.requires_approval,
        });

        if (needsApproval) {
          const { approvalId, promise } = createPendingApproval({
            userId: effUserId,
            sessionId: sessionId || 'ephemeral',
            tool: tc.name,
            input: parsedArgs,
            signal,
          });

          yield {
            step: 'approval_required',
            approval_id: approvalId,
            tool: tc.name,
            input: parsedArgs,
            id: tc.id,
          };

          const decision = await promise;
          yield {
            step: 'approval_resolved',
            approval_id: approvalId,
            tool: tc.name,
            approved: decision.approved,
            note: decision.note,
            id: tc.id,
          };

          if (!decision.approved) {
            rejectedOutput = JSON.stringify({
              rejected_by_user: true,
              tool: tc.name,
              note:
                decision.note ||
                'Tool execution was rejected by user policy/approval.',
            });
          }
        }

        if (signal?.aborted) break;

        let toolOutput: any;
        if (rejectedOutput !== null) {
          toolOutput = rejectedOutput;
        } else {
          const localTool = localToolMap.get(tc.name);
          const mcpEntry = mcpToolMap.get(tc.name);

          if (localTool) {
            try {
              toolOutput = await localTool.execute(parsedArgs);
            } catch (err: any) {
              toolOutput = `Tool execution error: ${err?.message || err}`;
            }
          } else if (mcpEntry) {
            toolOutput = await executeMcpToolCall(mcpEntry, parsedArgs);
          } else {
            toolOutput = `Unknown tool: ${tc.name}`;
          }
        }

        let parsedDict: any = null;
        if (typeof toolOutput === 'object' && toolOutput !== null) {
          parsedDict = toolOutput;
        } else if (
          typeof toolOutput === 'string' &&
          toolOutput.trim().startsWith('{')
        ) {
          try {
            parsedDict = JSON.parse(toolOutput);
          } catch {
            parsedDict = null;
          }
        }

        if (parsedDict && typeof parsedDict === 'object') {
          if (
            parsedDict.type === 'todo_list' &&
            Array.isArray(parsedDict.todos)
          ) {
            accumulator.collectedTodos = parsedDict.todos;
            yield { step: 'todo', todos: parsedDict.todos };
          } else if (
            parsedDict.type === 'session_memory' &&
            Array.isArray(parsedDict.memory)
          ) {
            yield { step: 'memory', memory: parsedDict.memory };
          }
        }

        const { compactedOutput, llmString } = compactAndGuardToolOutput(
          tc.name,
          toolOutput,
          sessionId,
          parsedArgs,
          effUserId
        );

        accumulator.updateToolObservation(
          tc.id,
          compactedOutput,
          isLastInBatch
        );

        if (
          tc.name !== 'manage_todos' &&
          accumulator.collectedTodos.length > 0
        ) {
          const inProgressIdx = accumulator.collectedTodos.findIndex(
            (t) => t.status === 'in_progress'
          );
          if (inProgressIdx !== -1) {
            accumulator.collectedTodos[inProgressIdx].status = 'completed';
            const nextPending = accumulator.collectedTodos.findIndex(
              (t) => !t.status || t.status === 'pending'
            );
            if (nextPending !== -1 && !isLastInBatch) {
              accumulator.collectedTodos[nextPending].status = 'in_progress';
            }
            if (sessionId) {
              await ChatSessionRepository.updateTodos(
                sessionId,
                accumulator.collectedTodos
              );
            }
            yield { step: 'todo', todos: [...accumulator.collectedTodos] };
          }
        }

        yield {
          step: 'observation',
          tool: tc.name,
          output: compactedOutput,
          id: tc.id,
        };

        const stageReminder = isLastInBatch
          ? buildStageReminder(currentDomain, toolOutput, compactedOutput)
          : '';

        llmMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: `${llmString}${stageReminder}`,
        });
      }
    }

    if (accumulator.collectedTodos.length > 0 && !signal?.aborted) {
      accumulator.collectedTodos = accumulator.collectedTodos.map((t) => ({
        ...t,
        status: 'completed',
      }));
      if (sessionId) {
        await ChatSessionRepository.updateTodos(
          sessionId,
          accumulator.collectedTodos
        );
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
    if (isAbortError(err) || signal?.aborted) {
      yield { step: 'status', message: 'Stopped by client request.' };
      yield { step: 'done' };
      return;
    }
    yield { step: 'error', error: err?.message || String(err) };
  } finally {
    if (
      sessionId &&
      depth === 0 &&
      (accumulator.collectedAnswer.length > 0 ||
        accumulator.collectedTraces.length > 0 ||
        accumulator.collectedTodos.length > 0)
    ) {
      try {
        accumulator.markRunningStepsDone();
        const fullAnswer = accumulator.getFullAnswer();
        await ChatSessionRepository.addMessage({
          session_id: sessionId,
          user_id: effUserId,
          role: 'assistant',
          content: fullAnswer || '(Completed tool execution)',
          thoughts: accumulator.collectedThoughts,
          tool_traces: accumulator.collectedTraces,
          todos: accumulator.collectedTodos,
          blocks: accumulator.collectedBlocks,
          usage: finalUsage,
        });
      } catch (err) {
        console.warn('Failed to persist assistant response:', err);
      }
    }
  }
}
