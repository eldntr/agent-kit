import type { ArtifactRef } from '../../shared';
import type { ApprovalMode } from '../policy/approval-policy';
import type { AgentRuntimePorts } from '../ports';
import type { AgentUsageSummary } from '../types';

export interface ToolStatePatch {
  todos?: any[];
  sessionMemory?: string[];
}

export interface ToolExecutionEnvelope {
  __envelope: true;
  llmText: string;
  compactedOutput?: unknown;
  artifacts?: ArtifactRef[];
  statePatch?: ToolStatePatch;
}

export function isToolExecutionEnvelope(value: unknown): value is ToolExecutionEnvelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as ToolExecutionEnvelope).__envelope === true &&
    typeof (value as ToolExecutionEnvelope).llmText === 'string'
  );
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, any>;
  domain?: string;
  requiresApproval?: boolean;
  execute: (args: Record<string, any>) => Promise<any>;
}

export interface BuildSessionToolsOptions {
  depth?: number;
  signal?: AbortSignal;
  model?: string;
  approvalMode?: ApprovalMode;
  ports?: AgentRuntimePorts;
  runSubagent?: (params: {
    task: string;
    context?: string;
    model?: string;
    skills?: string[];
  }) => Promise<{ answer: string; model: string; usage?: AgentUsageSummary }>;
}

export interface ToolContext {
  sessionId: string;
  userId: string;
  depth: number;
}

export type ToolProviderFn = (
  ctx: ToolContext,
  options?: BuildSessionToolsOptions
) => AgentToolDefinition[];
