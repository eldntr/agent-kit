import { type NextRequest, NextResponse } from 'next/server';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  connectMcpClientWithTimeout,
  withMcpTimeout,
} from '@/infra/llm-providers/mcp-client-manager';
import { resolveRequestAuth } from '@/server/http/auth';
import { appConfig } from '@/infra/config/env';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, verifyMcpServerSchema } from '@/server/http/validation';
import { assertSafeOutboundUrl } from '@/infra/security/ssrf';

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, verifyMcpServerSchema);
    if (!parsed.ok) return parsed.response;

    const auth = await resolveRequestAuth(req, parsed.data.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const server = parsed.data.server;

    let parsedUrl: URL;
    try {
      parsedUrl = await assertSafeOutboundUrl(server.url);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid MCP endpoint URL';
      return NextResponse.json({ status: 'error', message: msg }, { status: 400 });
    }

    const config = {
      ...server,
      url: parsedUrl.toString(),
    };

    const timeoutMs = appConfig.mcp.verifyTimeoutMs;
    let client: Client | null = null;
    try {
      client = await connectMcpClientWithTimeout(config, timeoutMs, req.signal);
      const activeClient = client;

      const listRes = await withMcpTimeout(
        () => activeClient.listTools(),
        timeoutMs,
        'Tool discovery',
        req.signal
      );

      const tools = (listRes.tools || []).map((tool) => ({
        name: tool.name,
        description: tool.description || '',
      }));

      return NextResponse.json({
        status: 'online',
        message: `Connected — ${tools.length} tool${tools.length === 1 ? '' : 's'} discovered`,
        tools,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        {
          status: 'error',
          message: `Connection failed: ${message}`,
        },
        { status: 200 }
      );
    } finally {
      if (client) {
        try {
          await client.close();
        } catch {
          // Ignore close errors during verification cleanup
        }
      }
    }
  });
}
