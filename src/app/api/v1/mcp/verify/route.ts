import { type NextRequest, NextResponse } from 'next/server';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { resolveRequestAuth } from '@/system/auth';
import { appConfig } from '@/system/config/env';
import { parseJsonBody, verifyMcpServerSchema } from '@/system/http/validation';
import { assertSafeOutboundUrl } from '@/system/security/ssrf';
import { connectMcpClient } from '@/llm/mcp/client-manager';

export async function POST(req: NextRequest) {
  let client: Client | null = null;
  try {
    const parsed = await parseJsonBody(req, verifyMcpServerSchema);
    if (!parsed.ok) return parsed.response;

    const auth = await resolveRequestAuth(req, parsed.data.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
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

    client = await Promise.race([
      connectMcpClient(config),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Connection timed out after ${timeoutMs / 1000}s`)),
          timeoutMs
        )
      ),
    ]);

    const listRes = await Promise.race([
      client.listTools(),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Tool discovery timed out after ${timeoutMs / 1000}s`)),
          timeoutMs
        )
      ),
    ]);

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
}
