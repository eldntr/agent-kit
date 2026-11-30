import type { ApprovalMode } from '../approval';
import type { AgentUsageSummary } from '../types';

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
