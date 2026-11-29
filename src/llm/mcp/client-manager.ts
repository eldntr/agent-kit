import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { appConfig } from '../../system/config/env';
import { MCPServerRepository } from '../../system/db/catalog-repo';
import { assertSafeOutboundUrl } from '../../system/security/ssrf';

export interface MCPToolEntry {
  prefixedName: string;
  originalName: string;
  serverName: string;
  description: string;
  inputSchema: Record<string, any>;
  serverConfig: Record<string, any>;
}

let _cachedSystemTools: MCPToolEntry[] | null = null;
let _lastCacheTime = 0;

export async function connectMcpClient(serverConfig: Record<string, any>): Promise<Client> {
  if (!serverConfig.is_system) {
    await assertSafeOutboundUrl(String(serverConfig.url || ''));
  }

  const client = new Client(
    {
      name: appConfig.mcp.clientName,
      version: appConfig.mcp.clientVersion,
    },
    { capabilities: {} }
  );

  const url = new URL(serverConfig.url);
  const transportType = (serverConfig.transport || 'sse').toLowerCase();
  const customHeaders =
    serverConfig.headers &&
    typeof serverConfig.headers === 'object' &&
    Object.keys(serverConfig.headers).length > 0
      ? (serverConfig.headers as Record<string, string>)
      : undefined;
  const transportOptions = customHeaders ? { requestInit: { headers: customHeaders } } : undefined;

  if (transportType === 'streamable_http' || transportType === 'http') {
    const transport = new StreamableHTTPClientTransport(url, transportOptions);
    await client.connect(transport);
  } else {
    const transport = new SSEClientTransport(url, transportOptions);
    await client.connect(transport);
  }

  return client;
}

export async function loadMcpToolsFromServers(
  servers: Record<string, any>[]
): Promise<MCPToolEntry[]> {
  const results: MCPToolEntry[] = [];

  await Promise.all(
    servers.map(async (srv) => {
      if (!srv || !srv.url || srv.is_active === false) return;
      const serverName = String(srv.name || 'mcp')
        .trim()
        .toLowerCase();

      let client: Client | null = null;
      try {
        client = await Promise.race([
          connectMcpClient(srv),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error('MCP connection timeout')),
              appConfig.mcp.connectTimeoutMs
            )
          ),
        ]);
        const listRes = await client.listTools();
        for (const t of listRes.tools || []) {
          const prefixedName = t.name.startsWith(`${serverName}_`)
            ? t.name
            : `${serverName}_${t.name}`;
          results.push({
            prefixedName,
            originalName: t.name,
            serverName,
            description: `[${serverName.toUpperCase()}] ${t.description || t.name}`,
            inputSchema: (t.inputSchema as Record<string, any>) || {
              type: 'object',
              properties: {},
            },
            serverConfig: srv,
          });
        }
      } catch (err: any) {
        console.warn(
          `[MCP] Could not load tools from '${serverName}' (${srv.url}): ${err?.message || err}`
        );
      } finally {
        if (client) {
          try {
            await client.close();
          } catch {
            // ignore close errors
          }
        }
      }
    })
  );

  return results;
}

export async function getSystemMcpTools(): Promise<MCPToolEntry[]> {
  const now = Date.now();
  if (_cachedSystemTools && now - _lastCacheTime < appConfig.mcp.cacheTtlMs) {
    return _cachedSystemTools;
  }
  const dbServers = await MCPServerRepository.listServers(undefined, {
    includeDecryptedHeaders: true,
  });
  const sysServers = dbServers.filter((s) => s.is_system && s.is_active !== false);
  const tools = await loadMcpToolsFromServers(sysServers);
  _cachedSystemTools = tools;
  _lastCacheTime = now;
  return tools;
}

export async function executeMcpToolCall(
  entry: MCPToolEntry,
  args: Record<string, any>
): Promise<any> {
  const normalizedArgs = { ...(args || {}) };

  let client: Client | null = null;
  try {
    client = await connectMcpClient(entry.serverConfig);
    const res = await client.callTool({
      name: entry.originalName,
      arguments: normalizedArgs,
    });

    let parsedRes: any = res;
    if (Array.isArray(res.content)) {
      const texts = res.content
        .map((c: any) => (c.type === 'text' ? c.text : JSON.stringify(c)))
        .join('\n');
      try {
        parsedRes = JSON.parse(texts);
      } catch {
        parsedRes = texts;
      }
    }

    return parsedRes;
  } catch (err: any) {
    return { error: `MCP tool '${entry.prefixedName}' failed: ${err?.message || err}` };
  } finally {
    if (client) {
      try {
        await client.close();
      } catch {
        // ignore
      }
    }
  }
}

export async function getMcpServerStatus(): Promise<Record<string, any>> {
  const dbServers = await MCPServerRepository.listServers();
  const sysServers = dbServers.filter((s) => s.is_system);
  const status: Record<string, any> = {};

  for (const s of sysServers) {
    status[s.name] = {
      transport: s.transport,
      description: s.description,
    };
  }
  return status;
}
