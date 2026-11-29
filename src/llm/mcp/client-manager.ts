import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { appConfig } from '../../system/config/env';
import { MCPServerRepository } from '../../system/db/catalog-repo';
import { logger } from '../../system/observability/logger';
import { assertSafeOutboundUrl } from '../../system/security/ssrf';

export interface MCPToolEntry {
  prefixedName: string;
  originalName: string;
  serverName: string;
  description: string;
  inputSchema: Record<string, any>;
  serverConfig: Record<string, any>;
}

const DEFAULT_MCP_CALL_TIMEOUT_MS = 30_000;

let _cachedSystemTools: MCPToolEntry[] | null = null;
let _lastCacheTime = 0;
let _inflightSystemToolsPromise: Promise<MCPToolEntry[]> | null = null;

/**
 * Runs an async operation with a timeout + AbortSignal while clearing timers and closing
 * any MCP client that resolves after a timeout/abort to prevent socket leaks.
 */
export async function withMcpTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  label: string,
  signal?: AbortSignal,
  onLateResolve?: (value: T) => void
): Promise<T> {
  if (signal?.aborted) {
    throw new Error(`${label} aborted`);
  }

  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`${label} aborted`));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    timer.unref?.();

    operation().then(
      (value) => {
        if (settled) {
          onLateResolve?.(value);
          return;
        }
        settled = true;
        cleanup();
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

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

/**
 * Connects to a single MCP server with strict timeout & automatic client close even if timed out.
 */
export async function connectMcpClientWithTimeout(
  serverConfig: Record<string, any>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<Client> {
  return withMcpTimeout(
    () => connectMcpClient(serverConfig),
    timeoutMs,
    'MCP connection',
    signal,
    (lateClient) => {
      void lateClient.close().catch(() => {});
    }
  );
}

async function loadMcpToolsWithDiagnostics(
  servers: Record<string, any>[]
): Promise<{ tools: MCPToolEntry[]; hadFailure: boolean }> {
  const results: MCPToolEntry[] = [];
  let hadFailure = false;

  await Promise.all(
    servers.map(async (srv) => {
      if (!srv || !srv.url || srv.is_active === false) return;
      const serverName = String(srv.name || 'mcp')
        .trim()
        .toLowerCase();

      let client: Client | null = null;
      try {
        client = await connectMcpClientWithTimeout(srv, appConfig.mcp.connectTimeoutMs);
        const activeClient = client;
        const listRes = await withMcpTimeout(
          () => activeClient.listTools(),
          appConfig.mcp.connectTimeoutMs,
          `MCP listTools for '${serverName}'`
        );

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
        hadFailure = true;
        logger.warn('Could not load MCP server tools', {
          server: serverName,
          url: srv.url,
          err,
        });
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

  return { tools: results, hadFailure };
}

export async function loadMcpToolsFromServers(
  servers: Record<string, any>[]
): Promise<MCPToolEntry[]> {
  const { tools } = await loadMcpToolsWithDiagnostics(servers);
  return tools;
}

export async function getSystemMcpTools(): Promise<MCPToolEntry[]> {
  const now = Date.now();
  if (_cachedSystemTools && now - _lastCacheTime < appConfig.mcp.cacheTtlMs) {
    return _cachedSystemTools;
  }

  if (_inflightSystemToolsPromise) {
    return _inflightSystemToolsPromise;
  }

  _inflightSystemToolsPromise = (async () => {
    const dbServers = await MCPServerRepository.listServers(undefined, {
      includeDecryptedHeaders: true,
    });
    const sysServers = dbServers.filter((s) => s.is_system && s.is_active !== false);
    const { tools, hadFailure } = await loadMcpToolsWithDiagnostics(sysServers);

    // Avoid poisoning cache with empty [] when all configured servers temporarily failed
    if (tools.length > 0 || !hadFailure) {
      _cachedSystemTools = tools;
      _lastCacheTime = Date.now();
    }
    return tools;
  })().finally(() => {
    _inflightSystemToolsPromise = null;
  });

  return _inflightSystemToolsPromise;
}

export async function executeMcpToolCall(
  entry: MCPToolEntry,
  args: Record<string, any>,
  signal?: AbortSignal
): Promise<any> {
  const normalizedArgs = { ...(args || {}) };

  let client: Client | null = null;
  try {
    client = await connectMcpClientWithTimeout(
      entry.serverConfig,
      appConfig.mcp.connectTimeoutMs,
      signal
    );
    const activeClient = client;
    const res = await withMcpTimeout(
      () =>
        activeClient.callTool({
          name: entry.originalName,
          arguments: normalizedArgs,
        }),
      DEFAULT_MCP_CALL_TIMEOUT_MS,
      `MCP tool '${entry.prefixedName}'`,
      signal
    );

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
