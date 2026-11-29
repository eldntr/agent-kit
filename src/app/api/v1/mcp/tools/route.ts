import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { getSystemMcpTools, getMcpServerStatus } from '@/llm/mcp/client-manager';
import { buildSessionAndBuiltinTools } from '@/llm/tools';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch MCP tools' },
      { status: 500 }
    );
  }
}
