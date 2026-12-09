import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { MemorySaver } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import {
  type AnyAgentMiddleware,
  createAgent,
  humanInTheLoopMiddleware,
  type InterruptOnConfig,
  modelFallbackMiddleware,
  summarizationMiddleware,
} from 'langchain';
import {
  type ApprovalMode,
  type ApprovalPolicyConfig,
  doesToolRequireApproval,
} from '../policy/approval-policy';
import type { AgentRuntimePorts, McpToolDescriptor } from '../ports';
import {
  type BuildSessionToolsOptions,
  buildSessionAndBuiltinTools,
  type RegisteredToolMeta,
  toLangChainTools,
} from '../tools';
import type { ChatStreamPayload } from '../types';
import {
  type AgentRunTracker,
  createHeadlessRejectMiddleware,
  createStageGateMiddleware,
  createToolOutputMiddleware,
} from './middleware';

export function buildInterruptOnMap(
  metadataByName: Map<string, RegisteredToolMeta>,
  approvalMode: ApprovalMode,
  approvalPolicy: ApprovalPolicyConfig
): Record<string, InterruptOnConfig> {
  if (approvalMode === 'off') return {};

  const interruptOn: Record<string, InterruptOnConfig> = {};
  for (const [name, meta] of metadataByName.entries()) {
    const gated = doesToolRequireApproval({
      toolName: name,
      originalToolName: meta.originalName,
      mode: approvalMode,
      explicitRequiresApproval: meta.explicitRequiresApproval,
      annotations: meta.annotations,
      trustReadOnlyAnnotation: meta.isSystemMcp,
      policy: approvalPolicy,
    });
    if (gated) {
      interruptOn[name] = { allowedDecisions: ['approve', 'reject'] };
    }
  }
  return interruptOn;
}

export interface CreateAppAgentParams {
  model: BaseChatModel;
  summarizationModel?: BaseChatModel;
  fallbackModels?: BaseChatModel[];
  primaryModelId?: string;
  fallbackModelIds?: ReadonlyArray<string>;
  tools: StructuredToolInterface[];
  systemPrompt?: string;
  checkpointer?: BaseCheckpointSaver;
  signal?: AbortSignal;
  headless?: boolean;
  interruptOn?: Record<string, InterruptOnConfig>;
  toolDomainMap?: Map<string, string>;
  sessionId?: string;
  userId?: string;
  tracker?: AgentRunTracker;
  ports?: Pick<AgentRuntimePorts, 'sessions' | 'artifacts' | 'config' | 'logger'>;
}

/**
 * Idiomatic LangChain v1 agent factory composing official built-in middlewares
 * (`summarizationMiddleware`, `modelFallbackMiddleware`, `humanInTheLoopMiddleware`) with
 * `agent-kit`'s domain policies (stage-gate & output compaction).
 */
export function createAppAgent(params: CreateAppAgentParams) {
  const {
    model,
    summarizationModel,
    fallbackModels = [],
    primaryModelId,
    fallbackModelIds,
    tools,
    systemPrompt,
    checkpointer,
    signal,
    headless = false,
    interruptOn = {},
    toolDomainMap = new Map<string, string>(),
    sessionId,
    userId = 'default',
    tracker,
    ports,
  } = params;

  const middleware: AnyAgentMiddleware[] = [];

  const maxContextTokens = ports?.config.maxContextTokens ?? 28_000;
  const compactKeepRecent = ports?.config.compactKeepRecent ?? 12;
  if (maxContextTokens >= 4000) {
    middleware.push(
      summarizationMiddleware({
        model: summarizationModel ?? model,
        trigger: { tokens: Math.floor(maxContextTokens * 0.85) },
        keep: { messages: Math.max(4, compactKeepRecent) },
      })
    );
  }

  if (fallbackModels.length > 0) {
    middleware.push(modelFallbackMiddleware(...fallbackModels));
  }

  middleware.push(
    createStageGateMiddleware(toolDomainMap, tracker, { primaryModelId, fallbackModelIds })
  );

  // Keep ToolOutputMiddleware wrapping HITL / HeadlessReject so rejected ToolMessages still
  // emit observation traces cleanly; `isGraphInterrupt(err)` inside ToolOutputMiddleware's
  // catch block ensures pending HITL interrupts never emit bogus error observations.
  if (ports && tracker) {
    middleware.push(
      createToolOutputMiddleware({
        sessionId,
        effUserId: userId,
        ports,
        tracker,
      })
    );
  }

  if (Object.keys(interruptOn).length > 0) {
    middleware.push(
      headless
        ? createHeadlessRejectMiddleware(interruptOn)
        : humanInTheLoopMiddleware({ interruptMode: 'per_call', interruptOn })
    );
  }

  return createAgent({
    model,
    tools,
    ...(systemPrompt ? { systemPrompt } : {}),
    middleware,
    checkpointer,
    signal,
  });
}

// Unbounded in-memory fallback intended only for dev/test when `ports.checkpointer` is omitted.
// Production always wires a persistent checkpointer via `src/server/agent-runtime.ts`.
let fallbackMemorySaver: MemorySaver | undefined;

function getFallbackMemorySaver(): MemorySaver {
  fallbackMemorySaver ??= new MemorySaver();
  return fallbackMemorySaver;
}

/**
 * Checks whether `toolName` matches the request's allowlist (exact, `*`, or `ns:*` wildcard).
 */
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

export interface BuildTurnAgentParams {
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
  runSubagent?: BuildSessionToolsOptions['runSubagent'];
}

/**
 * Assembles tools, models, checkpointer, approval gates, and tracing config for a single chat turn
 * by delegating middleware composition to `createAppAgent`.
 */
export async function buildTurnAgent(params: BuildTurnAgentParams) {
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
    runSubagent,
  } = params;

  const allowedTools = payload.allowed_tools?.length ? payload.allowed_tools : undefined;
  const localTools = buildSessionAndBuiltinTools(sessionId, effUserId, ports, {
    depth,
    signal,
    model: effModel,
    approvalMode,
    ports,
    runSubagent,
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
  const summarizationModel =
    ports.config.maxContextTokens >= 4000
      ? ports.llm.createChatModel({
          model: effModel,
          temperature: 0.1,
          maxRetries: ports.config.maxRetries,
          streaming: false,
        })
      : undefined;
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
    summarizationModel,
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
