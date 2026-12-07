import { DynamicStructuredTool, type StructuredToolInterface } from '@langchain/core/tools';
import type { ToolAnnotationsHint } from '../../shared';
import type { AgentRuntimePorts, McpToolDescriptor } from '../ports';
import type { AgentToolDefinition } from './types';

export interface RegisteredToolMeta {
  name: string;
  originalName?: string;
  domain?: string;
  explicitRequiresApproval?: boolean;
  annotations?: ToolAnnotationsHint;
  isSystemMcp?: boolean;
  isLocal: boolean;
}

function normalizeJsonSchema(rawSchema: Record<string, any> | undefined): Record<string, unknown> {
  if (!rawSchema || typeof rawSchema !== 'object' || Object.keys(rawSchema).length === 0) {
    return { type: 'object', properties: {} };
  }
  return {
    type: 'object',
    properties: {},
    ...rawSchema,
  };
}

function serializeToolResult(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw ?? '');
  } catch {
    return String(raw ?? '');
  }
}

/**
 * Adapts local `AgentToolDefinition` items and MCP tool descriptors into LangChain
 * `DynamicStructuredTool` instances while preserving domain/approval/annotation metadata.
 */
export function toLangChainTools(params: {
  localTools: ReadonlyArray<AgentToolDefinition>;
  mcpTools: ReadonlyArray<McpToolDescriptor>;
  builtInToolOverrides?: Record<string, { requires_approval?: boolean }>;
  ports: Pick<AgentRuntimePorts, 'mcp'>;
  signal?: AbortSignal;
}): {
  tools: StructuredToolInterface[];
  metadataByName: Map<string, RegisteredToolMeta>;
  toolDomainMap: Map<string, string>;
} {
  const { localTools, mcpTools, builtInToolOverrides = {}, ports, signal } = params;
  const tools: StructuredToolInterface[] = [];
  const metadataByName = new Map<string, RegisteredToolMeta>();
  const toolDomainMap = new Map<string, string>();

  for (const lt of localTools) {
    const explicitApproval =
      builtInToolOverrides[lt.name]?.requires_approval ?? lt.requiresApproval;

    const lcTool = new DynamicStructuredTool({
      name: lt.name,
      description: lt.description || lt.name,
      schema: normalizeJsonSchema(lt.parameters),
      func: async (args: Record<string, any>) => {
        try {
          const output = await lt.execute(args || {});
          return serializeToolResult(output);
        } catch (err: any) {
          return `Tool execution error: ${err?.message || err}`;
        }
      },
    });

    tools.push(lcTool);
    metadataByName.set(lt.name, {
      name: lt.name,
      domain: lt.domain,
      explicitRequiresApproval: explicitApproval,
      isLocal: true,
    });
    if (lt.domain) {
      toolDomainMap.set(lt.name.toLowerCase(), lt.domain);
    }
  }

  for (const mt of mcpTools) {
    if (metadataByName.has(mt.prefixedName)) continue;

    const explicitApproval =
      builtInToolOverrides[mt.prefixedName]?.requires_approval ??
      builtInToolOverrides[mt.originalName]?.requires_approval;

    const lcTool = new DynamicStructuredTool({
      name: mt.prefixedName,
      description: mt.description || mt.prefixedName,
      schema: normalizeJsonSchema(mt.inputSchema),
      func: async (args: Record<string, any>, _runManager, config) => {
        const effSignal = (config as { signal?: AbortSignal } | undefined)?.signal ?? signal;
        const output = await ports.mcp.executeToolCall(mt, args || {}, effSignal);
        return serializeToolResult(output);
      },
    });

    tools.push(lcTool);
    metadataByName.set(mt.prefixedName, {
      name: mt.prefixedName,
      originalName: mt.originalName,
      explicitRequiresApproval: explicitApproval,
      annotations: mt.annotations,
      isSystemMcp: Boolean(mt.serverConfig?.is_system),
      isLocal: false,
    });
  }

  return { tools, metadataByName, toolDomainMap };
}
