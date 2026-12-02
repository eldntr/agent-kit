import type OpenAI from 'openai';
import { compactAndPublishToolOutput } from '../context/output-compactor';
import { buildStageReminder } from '../context/prompt-builder';
import { doesToolRequireApproval, type ApprovalMode } from '../policy/approval-policy';
import type { AgentRuntimePorts, McpToolDescriptor } from '../ports';
import { isToolExecutionEnvelope, type AgentToolDefinition } from '../tools';
import type { AgentEvent } from '../types';
import type { BlockAccumulator } from './block-accumulator';
import type { RawToolCall } from './stream-turn';

export interface ToolExecutionParams {
  toolCalls: RawToolCall[];
  currentDomain: string;
  sessionId?: string;
  effUserId: string;
  approvalMode: ApprovalMode;
  headless?: boolean;
  builtInToolOverrides: Record<string, { requires_approval?: boolean }>;
  localToolMap: Map<string, AgentToolDefinition>;
  mcpToolMap: Map<string, McpToolDescriptor>;
  accumulator: BlockAccumulator;
  llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  signal?: AbortSignal;
  ports: Pick<AgentRuntimePorts, 'sessions' | 'artifacts' | 'mcp' | 'approval' | 'config'>;
  persistTodos?: (sessionId: string, todos: any[]) => Promise<void>;
}

function parseToolArgs(rawArgs: string): Record<string, any> {
  if (!rawArgs) return {};
  try {
    return JSON.parse(rawArgs);
  } catch {
    return { raw: rawArgs };
  }
}

function parseJsonObjectOutput(toolOutput: unknown): Record<string, any> | null {
  if (typeof toolOutput === 'object' && toolOutput !== null) {
    return toolOutput as Record<string, any>;
  }
  if (typeof toolOutput === 'string' && toolOutput.trim().startsWith('{')) {
    try {
      return JSON.parse(toolOutput) as Record<string, any>;
    } catch {
      return null;
    }
  }
  return null;
}

export async function* executeToolBatch(
  params: ToolExecutionParams
): AsyncGenerator<AgentEvent, void, unknown> {
  const {
    toolCalls,
    currentDomain,
    sessionId,
    effUserId,
    approvalMode,
    builtInToolOverrides,
    localToolMap,
    mcpToolMap,
    accumulator,
    llmMessages,
    signal,
    ports,
    persistTodos,
  } = params;
  const saveTodos =
    persistTodos ??
    ((sid: string, todos: any[]) => ports.sessions.updateTodos(sid, todos).then(() => {}));

  for (let tIdx = 0; tIdx < toolCalls.length; tIdx++) {
    if (signal?.aborted) break;

    const tc = toolCalls[tIdx];
    const isLastInBatch = tIdx === toolCalls.length - 1;
    const parsedArgs = parseToolArgs(tc.arguments);

    accumulator.appendToolAction({
      id: tc.id,
      tool: tc.name,
      input: parsedArgs,
      output: null as any,
      status: 'running' as const,
    });

    yield {
      step: 'action',
      tool: tc.name,
      input: parsedArgs,
      id: tc.id,
    };

    if (tc.name !== 'manage_todos' && accumulator.collectedTodos.length > 0 && tIdx === 0) {
      const runningIdx = accumulator.collectedTodos.findIndex((t) => t.status === 'in_progress');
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
        await saveTodos(sessionId, accumulator.collectedTodos);
      }
      yield { step: 'todo', todos: [...accumulator.collectedTodos] };
    }

    const localTool = localToolMap.get(tc.name);
    const mcpEntry = mcpToolMap.get(tc.name);

    let rejectedOutput: string | null = null;
    const needsApproval = doesToolRequireApproval({
      toolName: tc.name,
      originalToolName: mcpEntry?.originalName,
      mode: approvalMode,
      explicitRequiresApproval:
        builtInToolOverrides[tc.name]?.requires_approval ??
        (mcpEntry ? builtInToolOverrides[mcpEntry.originalName]?.requires_approval : undefined) ??
        localTool?.requiresApproval,
      annotations: mcpEntry?.annotations,
      trustReadOnlyAnnotation: Boolean(mcpEntry?.serverConfig?.is_system),
      policy: ports.config.approvalPolicy,
    });

    if (needsApproval && params.headless) {
      rejectedOutput = JSON.stringify({
        rejected_by_user: true,
        tool: tc.name,
        note: 'Interactive HITL approval is unavailable in headless automation mode.',
      });
    } else if (needsApproval) {
      const { approvalId, promise } = ports.approval.createPendingApproval({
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
          note: decision.note || 'Tool execution was rejected by user policy/approval.',
        });
      }
    }

    if (signal?.aborted) break;

    let toolOutput: any;
    if (rejectedOutput !== null) {
      toolOutput = rejectedOutput;
    } else {
      if (localTool) {
        try {
          toolOutput = await localTool.execute(parsedArgs);
        } catch (err: any) {
          toolOutput = `Tool execution error: ${err?.message || err}`;
        }
      } else if (mcpEntry) {
        toolOutput = await ports.mcp.executeToolCall(mcpEntry, parsedArgs, signal);
      } else {
        toolOutput = `Unknown tool: ${tc.name}`;
      }
    }

    if (isToolExecutionEnvelope(toolOutput)) {
      if (Array.isArray(toolOutput.statePatch?.todos)) {
        accumulator.collectedTodos = toolOutput.statePatch.todos;
        yield { step: 'todo', todos: toolOutput.statePatch.todos };
      }
      if (Array.isArray(toolOutput.statePatch?.sessionMemory)) {
        yield { step: 'memory', memory: toolOutput.statePatch.sessionMemory };
      }
    } else {
      const parsedDict = parseJsonObjectOutput(toolOutput);
      if (parsedDict) {
        if (parsedDict.type === 'todo_list' && Array.isArray(parsedDict.todos)) {
          accumulator.collectedTodos = parsedDict.todos;
          yield { step: 'todo', todos: parsedDict.todos };
        } else if (parsedDict.type === 'session_memory' && Array.isArray(parsedDict.memory)) {
          yield { step: 'memory', memory: parsedDict.memory };
        }
      }
    }

    const { compactedOutput, llmString, artifacts } = await compactAndPublishToolOutput({
      toolName: tc.name,
      rawOutput: toolOutput,
      sessionId,
      toolArgs: parsedArgs,
      userId: effUserId,
      limits: { maxToolOutputChars: ports.config.maxToolOutputChars },
      artifactsPort: ports.artifacts,
    });

    if (artifacts.length > 0) {
      accumulator.addArtifacts(artifacts);
      yield {
        step: 'artifact',
        artifacts,
        tool: tc.name,
        id: tc.id,
      };
    }

    accumulator.updateToolObservation(tc.id, compactedOutput, isLastInBatch);

    if (tc.name !== 'manage_todos' && accumulator.collectedTodos.length > 0) {
      const inProgressIdx = accumulator.collectedTodos.findIndex((t) => t.status === 'in_progress');
      if (inProgressIdx !== -1) {
        accumulator.collectedTodos[inProgressIdx].status = 'completed';
        const nextPending = accumulator.collectedTodos.findIndex(
          (t) => !t.status || t.status === 'pending'
        );
        if (nextPending !== -1 && !isLastInBatch) {
          accumulator.collectedTodos[nextPending].status = 'in_progress';
        }
        if (sessionId) {
          await saveTodos(sessionId, accumulator.collectedTodos);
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
      ? buildStageReminder(
          currentDomain,
          isToolExecutionEnvelope(toolOutput) ? toolOutput.llmText : toolOutput,
          compactedOutput
        )
      : '';

    llmMessages.push({
      role: 'tool',
      tool_call_id: tc.id,
      content: `${llmString}${stageReminder}`,
    });
  }
}
