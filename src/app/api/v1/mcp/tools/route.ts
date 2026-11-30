import { type NextRequest, NextResponse } from 'next/server';
import { buildSessionAndBuiltinTools } from '@/agent/tools';
import { getMcpServerStatus, getSystemMcpTools } from '@/infra/llm-providers/mcp-client-manager';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { resolveRequestAuth } from '@/server/http/auth';
import { createDefaultAgentRuntimePorts } from '@/server/wiring/agent-runtime';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const ports = createDefaultAgentRuntimePorts();
    const [mcpTools, servers] = await Promise.all([getSystemMcpTools(), getMcpServerStatus()]);
    const localTools = buildSessionAndBuiltinTools('status-check', auth.userId, ports);

    const toolsSummary = [
      ...localTools.map((t) => ({
        name: t.name,
        description: t.description,
      })),
      ...mcpTools.map((mt) => ({
        name: mt.prefixedName,
        description: mt.description,
      })),
    ];

    return NextResponse.json({
      servers,
      total_tools: toolsSummary.length,
      tools: toolsSummary,
    });
  });
}
