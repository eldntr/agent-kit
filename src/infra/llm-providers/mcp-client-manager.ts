import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ToolAnnotationsHint } from '../../shared';
import { appConfig } from '../config/env';
import { MCPServerRepository } from '../db/catalog-repo';
import { logger } from '../observability/logger';
import { assertSafeOutboundUrl } from '../security/ssrf';

export interface MCPToolEntry {
  prefixedName: string;
  originalName: string;
  serverName: string;
  description: string;
  inputSchema: Record<string, any>;
  serverConfig: Record<string, any>;
  annotations?: ToolAnnotationsHint;
}

export interface PooledMcpClientLike {
  callTool: (params: any) => Promise<any>;
  listTools?: () => Promise<any>;
  close: () => Promise<any>;
}

const DEFAULT_MCP_CALL_TIMEOUT_MS = 30_000;
const DEFAULT_MCP_POOL_IDLE_TTL_MS = 300_000;

let _cachedSystemTools: MCPToolEntry[] | null = null;
let _lastCacheTime = 0;
let _inflightSystemToolsPromise: Promise<MCPToolEntry[]> | null = null;

/**
 * Builds a deterministic pool key for an MCP server config (canonicalizing headers order).
 */
export function buildMcpPoolKey(serverConfig: Record<string, any>): string {
  const name = String(serverConfig.name || 'mcp')
    .trim()
    .toLowerCase();
  const url = String(serverConfig.url || '').trim();
  const transport = String(serverConfig.transport || 'sse')
    .trim()
    .toLowerCase();
  const headers =
    serverConfig.headers && typeof serverConfig.headers === 'object'
      ? Object.keys(serverConfig.headers)
          .sort()
          .map((k) => [k.toLowerCase(), String(serverConfig.headers[k])])
      : [];
  const raw = JSON.stringify({ name, url, transport, isSystem: !!serverConfig.is_system, headers });
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

interface PoolEntry<T extends PooledMcpClientLike> {
  key: string;
  client: T;
  createdAt: number;
  lastUsedAt: number;
}

/**
 * Persistent connection pool for MCP clients keyed by server config with idle TTL eviction
 * and concurrent handshake coalescing.
 */
export class McpConnectionPool<T extends PooledMcpClientLike = Client> {
  private readonly entries = new Map<string, PoolEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly connectFn: (
      serverConfig: Record<string, any>,
      timeoutMs: number,
      signal?: AbortSignal
    ) => Promise<T>,
    private readonly idleTtlMs: number = DEFAULT_MCP_POOL_IDLE_TTL_MS
  ) {}

  private ensureSweepTimer(): void {
    if (this.sweepTimer || this.idleTtlMs <= 0) return;
    const intervalMs = Math.max(100, Math.min(this.idleTtlMs, 60_000));
    this.sweepTimer = setInterval(() => {
      void this.evictExpired();
    }, intervalMs);
    this.sweepTimer.unref?.();
  }

  public size(): number {
    return this.entries.size;
  }

  public async acquire(
    serverConfig: Record<string, any>,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<{ client: T; key: string; reused: boolean }> {
    const key = buildMcpPoolKey(serverConfig);
    const existing = this.entries.get(key);
    if (existing) {
      existing.lastUsedAt = Date.now();
      return { client: existing.client, key, reused: true };
    }

    const pending = this.inflight.get(key);
    if (pending) {
      const client = await pending;
      return { client, key, reused: true };
    }

    const connectPromise = this.connectFn(serverConfig, timeoutMs, signal)
      .then((client) => {
        const now = Date.now();
        this.entries.set(key, { key, client, createdAt: now, lastUsedAt: now });
        this.ensureSweepTimer();
        return client;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, connectPromise);
    const client = await connectPromise;
    return { client, key, reused: false };
  }

  public async evict(serverConfigOrKey: Record<string, any> | string): Promise<void> {
    const key =
      typeof serverConfigOrKey === 'string'
        ? serverConfigOrKey
        : buildMcpPoolKey(serverConfigOrKey);
    const existing = this.entries.get(key);
    if (!existing) return;
    this.entries.delete(key);
    await Promise.resolve(existing.client.close()).catch(() => {});
  }

  public async evictExpired(now: number = Date.now()): Promise<number> {
    let evicted = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (now - entry.lastUsedAt >= this.idleTtlMs) {
        this.entries.delete(key);
        evicted += 1;
        await Promise.resolve(entry.client.close()).catch(() => {});
      }
    }
    if (this.entries.size === 0 && this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    return evicted;
  }

  public async closeAll(): Promise<void> {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    const entries = Array.from(this.entries.values());
    this.entries.clear();
    await Promise.all(
      entries.map((entry) => Promise.resolve(entry.client.close()).catch(() => {}))
    );
  }
}

export const mcpConnectionPool = new McpConnectionPool<Client>(
  (serverConfig, timeoutMs, signal) => connectMcpClientWithTimeout(serverConfig, timeoutMs, signal),
  DEFAULT_MCP_POOL_IDLE_TTL_MS
);

export async function closeAllMcpConnections(): Promise<void> {
  await mcpConnectionPool.closeAll();
}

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
          let annotations: ToolAnnotationsHint | undefined;
          if (t.annotations && typeof t.annotations === 'object') {
            const rawAnn = t.annotations as Record<string, unknown>;
            const extracted: ToolAnnotationsHint = {};
            if (typeof rawAnn.readOnlyHint === 'boolean') {
              extracted.readOnlyHint = rawAnn.readOnlyHint;
            }
            if (typeof rawAnn.destructiveHint === 'boolean') {
              extracted.destructiveHint = rawAnn.destructiveHint;
            }
            if (typeof rawAnn.idempotentHint === 'boolean') {
              extracted.idempotentHint = rawAnn.idempotentHint;
            }
            if (typeof rawAnn.openWorldHint === 'boolean') {
              extracted.openWorldHint = rawAnn.openWorldHint;
            }
            if (Object.keys(extracted).length > 0) {
              annotations = extracted;
            }
          }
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
            ...(annotations ? { annotations } : {}),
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

export async function executePooledMcpCall<T extends PooledMcpClientLike>(
  pool: McpConnectionPool<T>,
  entry: MCPToolEntry,
  args: Record<string, any>,
  signal?: AbortSignal
): Promise<any> {
  const normalizedArgs = { ...(args || {}) };
  let lastErr: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let acquiredKey: string | undefined;
    try {
      const acquired = await pool.acquire(
        entry.serverConfig,
        appConfig.mcp.connectTimeoutMs,
        signal
      );
      acquiredKey = acquired.key;
      const activeClient = acquired.client;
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
      lastErr = err;
      if (acquiredKey) {
        await pool.evict(acquiredKey);
      } else {
        await pool.evict(entry.serverConfig);
      }
      if (signal?.aborted) break;
    }
  }

  return {
    error: `MCP tool '${entry.prefixedName}' failed: ${(lastErr as Error)?.message || lastErr}`,
  };
}

export async function executeMcpToolCall(
  entry: MCPToolEntry,
  args: Record<string, any>,
  signal?: AbortSignal
): Promise<any> {
  return executePooledMcpCall(mcpConnectionPool, entry, args, signal);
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
