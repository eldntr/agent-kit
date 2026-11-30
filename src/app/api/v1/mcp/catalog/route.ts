import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { MCPServerRepository } from '@/infra/db/catalog-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { createMcpServerSchema, parseJsonBody } from '@/server/http/validation';
import { assertSafeOutboundUrl } from '@/infra/security/ssrf';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const items = await MCPServerRepository.listServers(auth.userId);
    return NextResponse.json({
      servers: items,
      total: items.length,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, createMcpServerSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    try {
      await assertSafeOutboundUrl(payload.url);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid MCP server URL';
      throw new AppError(400, 'INVALID_URL', msg);
    }

    const record = await MCPServerRepository.createServer(payload, auth.userId);
    return NextResponse.json(record);
  });
}
