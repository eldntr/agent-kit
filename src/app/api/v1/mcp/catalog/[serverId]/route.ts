import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { MCPServerRepository } from '@/infra/db/catalog-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';

export async function DELETE(req: NextRequest, context: { params: Promise<{ serverId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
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
  });
}
