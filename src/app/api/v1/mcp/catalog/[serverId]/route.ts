import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { MCPServerRepository } from '@/system/db/catalog-repo';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ serverId: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { serverId } = await context.params;
    const deleted = await MCPServerRepository.deleteServer(serverId, auth.userId);
    if (!deleted) {
      return NextResponse.json(
        { detail: 'MCP server not found or cannot be deleted' },
        { status: 404 }
      );
    }
    return NextResponse.json({
      status: 'success',
      message: 'MCP server deleted',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to delete MCP server' },
      { status: 500 }
    );
  }
}
