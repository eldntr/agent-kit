import { type NextRequest, NextResponse } from 'next/server';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { resolveRequestAuth } from '@/system/auth';
import { appConfig } from '@/system/config/env';
import { assertSafeOutboundUrl } from '@/system/security/ssrf';
import { connectMcpClient } from '@/llm/mcp/client-manager';

interface VerifyServerInput {
  name?: string;
  url?: string;
  transport?: string;
  headers?: Record<string, string>;
}

export async function POST(req: NextRequest) {
  let client: Client | null = null;
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as { server?: VerifyServerInput };
    const server = body?.server;

    if (!server || typeof server.url !== 'string' || !server.url.trim()) {
      return NextResponse.json(
        { status: 'error', message: 'Server endpoint URL is required' },
        { status: 400 }
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = await assertSafeOutboundUrl(server.url.trim());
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
