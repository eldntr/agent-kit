import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { StructuredToolInterface } from '@langchain/core/tools';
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
  createHeadlessRejectMiddleware,
  createStageGateMiddleware,
  createToolOutputMiddleware,
  type AgentRunTracker,
} from './middleware';
import {
  type ApprovalMode,
  type ApprovalPolicyConfig,
  doesToolRequireApproval,
} from '../policy/approval-policy';
import type { AgentRuntimePorts } from '../ports';
import type { RegisteredToolMeta } from '../tools';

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
        model,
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
