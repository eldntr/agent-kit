import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { MCPServerRepository } from '@/system/db/catalog-repo';
import { createMcpServerSchema, parseJsonBody } from '@/system/http/validation';
import { assertSafeOutboundUrl } from '@/system/security/ssrf';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const items = await MCPServerRepository.listServers(auth.userId);
    return NextResponse.json({
      servers: items,
      total: items.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to list MCP catalog' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, createMcpServerSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    try {
      await assertSafeOutboundUrl(payload.url);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid MCP server URL';
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const record = await MCPServerRepository.createServer(payload, auth.userId);
    return NextResponse.json(record);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to register MCP server' },
      { status: 500 }
    );
  }
}
