/**
 * Session-Scoped, YAML-Declared, and Pluggable Tools for Agent Kit:
 * 1. Core built-ins: `activate_skill`, memory tools, `manage_todos`, sandbox tools, `web_fetch`, `delegate_subagent`.
 * 2. YAML-declarative HTTP tools loaded dynamically from `config/tools.yaml` & `config/tools/*.yaml` (including `serp_search`).
 * 3. Custom runtime tool providers registered via `registerToolProvider`.
 */
import { applyToolOverrides, getBuiltInToolsConfig } from '../../system/config/app-manifest';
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
  sessionId?: string,
  userId = 'default',
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  const ctx: ToolContext = {
    sessionId: sessionId || 'ephemeral',
    userId: (userId || 'default').trim() || 'default',
    depth: options?.depth ?? 0,
  };

  const toolsConfig = getBuiltInToolsConfig();
  const declarativeHttpTools = buildDeclarativeHttpTools(toolsConfig, options);
  const declarativeNames = new Set(declarativeHttpTools.map((t) => t.name));

  const customProvidedTools = getCustomToolProviders().flatMap((provider) =>
    provider(ctx, options)
  );

  const baseTools: AgentToolDefinition[] = [
    ...buildSkillTools(ctx),
    ...buildMemoryTools(ctx, options?.ports),
    ...buildTodoTools(ctx, options?.ports),
    ...buildSandboxTools(ctx, options),
    ...buildWebTools(options),
    ...(declarativeNames.has('serp_search') ? [] : [buildSerpFallbackTool(options)]),
    ...buildSubagentTools(ctx, options),
    ...customProvidedTools,
    ...declarativeHttpTools,
  ];

  // Deduplicate by tool name (later declarative/custom definitions win) while applying YAML overrides
  const uniqueByName = new Map<string, AgentToolDefinition>();
  for (const tool of baseTools) {
    uniqueByName.set(tool.name, tool);
  }

  return applyToolOverrides([...uniqueByName.values()], toolsConfig);
}
