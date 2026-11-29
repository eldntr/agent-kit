/**
 * Session-Scoped & Built-In Tools for Decision Agent:
 * 1. `activate_skill`: Loads SOP instructions from MongoDB `skills` collection.
 * 2. `remember_in_session` / `forget_in_session` / user memory tools.
 * 3. `manage_todos`: Interactive To-Do list persisted per session.
 * 4. `run_linux_sandbox` & `run_python_sandbox` & `save_session_file`.
 * 5. `serp_search`: Real-time web & news search via SERP engine.
 * 6. `delegate_subagent`: Bounded single-level sub-agent delegation (`depth === 0` only).
 */
import {
  applyToolOverrides,
  getBuiltInToolsConfig,
} from '../../system/config/app-manifest';
import { buildMemoryTools } from './memory-tools';
import { buildSandboxTools } from './sandbox-tools';
import { buildSearchTools } from './search-tools';
import { buildSkillTools } from './skill-tools';
import { buildSubagentTools } from './subagent-tools';
import { buildTodoTools } from './todo-tools';
import type {
  AgentToolDefinition,
  BuildSessionToolsOptions,
  ToolContext,
} from './types';

export type { AgentToolDefinition, BuildSessionToolsOptions, ToolContext };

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

  const baseTools: AgentToolDefinition[] = [
    ...buildSkillTools(ctx),
    ...buildMemoryTools(ctx),
    ...buildTodoTools(ctx),
    ...buildSandboxTools(ctx, options),
    ...buildSearchTools(options),
    ...buildSubagentTools(ctx, options),
  ];

  return applyToolOverrides(baseTools, getBuiltInToolsConfig());
}
