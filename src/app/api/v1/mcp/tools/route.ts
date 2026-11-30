import { type NextRequest, NextResponse } from 'next/server';
import { getMcpServerStatus, getSystemMcpTools } from '@/llm/mcp/client-manager';
import { buildSessionAndBuiltinTools } from '@/llm/tools';
import { resolveRequestAuth } from '@/system/auth';
import { AppError, withApiHandler } from '@/system/http/api-handler';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const [mcpTools, servers] = await Promise.all([getSystemMcpTools(), getMcpServerStatus()]);
    const localTools = buildSessionAndBuiltinTools('status-check', auth.userId);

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
