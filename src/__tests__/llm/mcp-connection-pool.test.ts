import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMcpPoolKey,
  executePooledMcpCall,
  McpConnectionPool,
  type MCPToolEntry,
  type PooledMcpClientLike,
} from '../../infra/llm-providers/mcp-client-manager';

describe('McpConnectionPool', () => {
  it('generates canonical pool keys independent of header key order', () => {
    const k1 = buildMcpPoolKey({
      name: 'Market',
      url: 'https://mcp.example.com/sse',
      transport: 'sse',
      headers: { Authorization: 'Bearer a', 'X-Org': '1' },
    });
    const k2 = buildMcpPoolKey({
      name: 'market',
      url: 'https://mcp.example.com/sse',
      transport: 'SSE',
      headers: { 'x-org': '1', authorization: 'Bearer a' },
    });
    assert.equal(k1, k2);
  });

  it('reuses connections and coalesces concurrent connects for same server', async () => {
    let connectCount = 0;
    let closeCount = 0;

    const pool = new McpConnectionPool<PooledMcpClientLike>(async () => {
      connectCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return {
        callTool: async () => ({ content: [{ type: 'text', text: '{"ok":true}' }] }),
        close: async () => {
          closeCount += 1;
        },
      };
    }, 60_000);

    const cfg = { name: 'alpha', url: 'https://mcp.example.com/sse', transport: 'sse' };
    const [a, b] = await Promise.all([pool.acquire(cfg, 1000), pool.acquire(cfg, 1000)]);
    assert.equal(connectCount, 1);
    assert.strictEqual(a.client, b.client);

    const c = await pool.acquire(cfg, 1000);
    assert.equal(c.reused, true);
    assert.equal(connectCount, 1);

    await pool.closeAll();
    assert.equal(closeCount, 1);
    assert.equal(pool.size(), 0);
  });

  it('evicts stale connection on call failure and retries once on fresh client', async () => {
    let connectCount = 0;
    let closedStale = false;

    const pool = new McpConnectionPool<PooledMcpClientLike>(async () => {
      connectCount += 1;
      const idx = connectCount;
      return {
        callTool: async () => {
          if (idx === 1) throw new Error('ECONNRESET');
          return { content: [{ type: 'text', text: '{"recovered":true}' }] };
        },
        close: async () => {
          if (idx === 1) closedStale = true;
        },
      };
    }, 60_000);

    const entry: MCPToolEntry = {
      prefixedName: 'srv_ping',
      originalName: 'ping',
      serverName: 'srv',
      description: 'ping',
      inputSchema: { type: 'object', properties: {} },
      serverConfig: { name: 'srv', url: 'https://srv.example.com/sse', transport: 'sse' },
    };

    const result = await executePooledMcpCall(pool, entry, {});
    assert.deepEqual(result, { recovered: true });
    assert.equal(connectCount, 2);
    assert.equal(closedStale, true);

    await pool.closeAll();
  });

  it('evicts entries past idle TTL', async () => {
    let closed = 0;
    const pool = new McpConnectionPool<PooledMcpClientLike>(
      async () => ({
        callTool: async () => ({ content: [] }),
        close: async () => {
          closed += 1;
        },
      }),
      50
    );

    await pool.acquire({ name: 'ttl', url: 'https://ttl.example.com/sse' }, 1000);
    assert.equal(pool.size(), 1);
    const evicted = await pool.evictExpired(Date.now() + 200);
    assert.equal(evicted, 1);
    assert.equal(closed, 1);
    assert.equal(pool.size(), 0);
  });
});
