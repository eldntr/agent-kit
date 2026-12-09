/**
 * Session-Scoped, YAML-Declared, and Pluggable Tools for Agent Kit.
 * Strictly depends only on `src/agent/ports.ts` and `src/shared/`.
 */
import { applyToolOverrides } from '../../shared';
import type { AgentRuntimePorts } from '../ports';
import { buildDeclarativeHttpTools } from './http-service-tools';
import { buildMemoryTools } from './memory-tools';
import { getCustomToolProviders, registerToolProvider, unregisterToolProvider } from './registry';
import { buildSandboxTools } from './sandbox-tools';
import { buildSkillTools } from './skill-tools';
import { buildSubagentTools } from './subagent-tools';
import { buildTodoTools } from './todo-tools';
import {
  isToolExecutionEnvelope,
  type AgentToolDefinition,
  type BuildSessionToolsOptions,
  type ToolContext,
  type ToolExecutionEnvelope,
  type ToolProviderFn,
  type ToolStatePatch,
} from './types';
import { buildSerpFallbackTool, buildWebTools } from './web-tools';

export { toLangChainTools, type RegisteredToolMeta } from './langchain-tools';
export { getCustomToolProviders, registerToolProvider, unregisterToolProvider };
export { isToolExecutionEnvelope };
export type {
  AgentToolDefinition,
  BuildSessionToolsOptions,
  ToolContext,
  ToolExecutionEnvelope,
  ToolProviderFn,
  ToolStatePatch,
};

export function buildSessionAndBuiltinTools(
  sessionId: string | undefined,
  userId: string,
  ports: AgentRuntimePorts,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  const ctx: ToolContext = {
    sessionId: sessionId || 'ephemeral',
    userId: (userId || 'default').trim() || 'default',
    depth: options?.depth ?? 0,
  };

  const toolsConfig = ports.config.tools;
  const declarativeHttpTools = buildDeclarativeHttpTools(toolsConfig, ports, options);
  const declarativeNames = new Set(declarativeHttpTools.map((t) => t.name));

  const mergedOptions: BuildSessionToolsOptions = { ...options, ports };
  const customProvidedTools = getCustomToolProviders().flatMap((provider) =>
    provider(ctx, mergedOptions)
  );

  const baseTools: AgentToolDefinition[] = [
    ...buildSkillTools(ctx, ports),
    ...buildMemoryTools(ctx, ports),
    ...buildTodoTools(ctx, ports),
    ...buildSandboxTools(ctx, ports, mergedOptions),
    ...buildWebTools(ports, mergedOptions),
    ...(declarativeNames.has('serp_search') ? [] : [buildSerpFallbackTool(ports, mergedOptions)]),
    ...buildSubagentTools(ctx, mergedOptions),
    ...customProvidedTools,
    ...declarativeHttpTools,
  ];

  const uniqueByName = new Map<string, AgentToolDefinition>();
  for (const tool of baseTools) {
    uniqueByName.set(tool.name, tool);
  }

  return applyToolOverrides([...uniqueByName.values()], toolsConfig);
}
