import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { getToolDomain, selectSingleStageToolBatch } from '../../agent/policy/stage-gate';
import {
  buildSessionAndBuiltinTools,
  registerToolProvider,
  unregisterToolProvider,
} from '../../agent/tools';
import {
  buildDeclarativeHttpTools,
  buildHttpRequest,
  readBoundedResponseText,
  shapeHttpResponse,
} from '../../agent/tools/http-service-tools';
import { buildWebTools, extractReadableTextFromHtml } from '../../agent/tools/web-tools';
import {
  clearAppManifestCache,
  getConfigDir,
  loadBuiltInToolsConfig,
} from '../../infra/config/app-manifest';
import { assertSafeOutboundUrl } from '../../infra/security/ssrf';
import { createDefaultAgentRuntimePorts } from '../../server/agent-runtime';

describe('Scalable YAML tools, declarative HTTP engine, web_fetch, and tool registry', () => {
  afterEach(() => {
    clearAppManifestCache();
    unregisterToolProvider('test_provider');
  });

  it('loads declarative HTTP tools from config/tools.yaml and modular config/tools/*.yaml drop-ins', () => {
    const repoTools = loadBuiltInToolsConfig(getConfigDir(process.cwd(), {}), {});
    assert.ok(repoTools.serp_search?.http);
    assert.equal(repoTools.serp_search?.http?.service, 'serp');
    assert.equal(repoTools.serp_search?.domain, 'web');
    assert.ok(repoTools.web_fetch);
    assert.equal(repoTools.web_fetch?.domain, 'web');

    // Modular drop-in YAML under config/tools/*.yaml merges without touching code
    const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), 'yaml-tools-dropin-'));
    try {
      fs.writeFileSync(
        path.join(tmpCfg, 'tools.yaml'),
        ['serp_search:', '  enabled: true', '  domain: web'].join('\n')
      );
      fs.mkdirSync(path.join(tmpCfg, 'tools'));
      fs.writeFileSync(
        path.join(tmpCfg, 'tools', 'github.yaml'),
        [
          'github_get_repo:',
          '  enabled: true',
          '  requires_approval: false',
          '  domain: github',
          '  description: Fetch GitHub repo metadata.',
          '  parameters:',
          '    owner:',
          '      type: string',
          '      required: true',
          '      description: Repository owner',
          '    repo:',
          '      type: string',
          '      required: true',
          '      description: Repository name',
          '  http:',
          '    url: https://93.184.216.34',
          '    method: GET',
          '    path: /repos/{{owner}}/{{repo}}',
        ].join('\n')
      );

      const merged = loadBuiltInToolsConfig(tmpCfg, {});
      assert.ok(merged.serp_search);
      assert.ok(merged.github_get_repo?.http);
      assert.equal(merged.github_get_repo?.domain, 'github');
      assert.deepEqual(merged.github_get_repo?.parameters?.owner?.required, true);
    } finally {
      fs.rmSync(tmpCfg, { recursive: true, force: true });
    }
  });

  it('executes YAML-declared GET and POST HTTP tools with interpolation, field picking, and SSRF guard', async () => {
    const capturedCalls: Array<{ url: string; method: string; headers: any; body?: string }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedCalls.push({
        url: String(input),
        method: init?.method || 'GET',
        headers: init?.headers,
        body: init?.body ? String(init.body) : undefined,
      });

      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'issue_99', status: 'created' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(
        JSON.stringify({
          data: {
            items: [
              { title: 'Item 1', content: 'First snippet', url: 'https://example.com/1' },
              { title: 'Item 2', snippet: 'Fallback snippet', url: 'https://example.com/2' },
              { title: 'Item 3', snippet: 'Should be sliced', url: 'https://example.com/3' },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const runtimePorts = createDefaultAgentRuntimePorts();
      const tools = buildDeclarativeHttpTools(
        {
          docs_lookup: {
            enabled: true,
            domain: 'docs',
            requires_approval: false,
            description: 'Search public docs API.',
            parameters: {
              topic: { type: 'string', required: true },
              limit: { type: 'integer', default: 2 },
            },
            http: {
              url: 'https://93.184.216.34/v1',
              method: 'GET',
              path: '/v1/topics/{{topic}}',
              query_params: { max: '{{limit}}', optional_empty: '{{unused}}' },
              headers: { 'X-Api-Key': 'secret-token', EmptyHeader: '' },
              response_path: 'data.items',
              limit_param: 'limit',
              pick_fields: { title: 'title', summary: 'content|snippet' },
            },
          },
          ticket_create: {
            enabled: true,
            domain: 'tickets',
            requires_approval: true,
            description: 'Create issue ticket.',
            parameters: {
              title: { type: 'string', required: true },
              priority: { type: 'integer', default: 1 },
            },
            http: {
              url: 'https://93.184.216.34',
              method: 'POST',
              path: '/tickets',
              body: { title: '{{title}}', priority: '{{priority}}' },
            },
          },
          ssrf_bad: {
            enabled: true,
            description: 'Blocked localhost URL',
            http: {
              url: 'http://127.0.0.1:8080',
              method: 'GET',
              path: '/secret',
            },
          },
        },
        runtimePorts
      );

      assert.equal(tools.length, 3);
      assert.equal(tools[0].domain, 'docs');
      assert.equal(tools[1].requiresApproval, true);

      // Safe HTTP method (GET) defaults requiresApproval=false; mutating methods (POST/DELETE) default true unless overridden
      const inferredApprovalTools = buildDeclarativeHttpTools(
        {
          http_get_default: {
            enabled: true,
            description: 'GET without explicit requires_approval',
            http: { url: 'https://93.184.216.34', method: 'GET', path: '/items' },
          },
          http_post_default: {
            enabled: true,
            description: 'POST without explicit requires_approval',
            http: { url: 'https://93.184.216.34', method: 'POST', path: '/items' },
          },
          http_delete_default: {
            enabled: true,
            description: 'DELETE without explicit requires_approval',
            http: { url: 'https://93.184.216.34', method: 'DELETE', path: '/items/1' },
          },
          http_post_explicit_safe: {
            enabled: true,
            requires_approval: false,
            description: 'POST explicitly marked safe query RPC',
            http: { url: 'https://93.184.216.34', method: 'POST', path: '/query' },
          },
        },
        runtimePorts
      );
      assert.equal(inferredApprovalTools[0].requiresApproval, false);
      assert.equal(inferredApprovalTools[1].requiresApproval, true);
      assert.equal(inferredApprovalTools[2].requiresApproval, true);
      assert.equal(inferredApprovalTools[3].requiresApproval, false);

      // GET execution: path prefix dedup + URL encoding + optional query omit + field picking + limit slice
      const getOut = JSON.parse(await tools[0].execute({ topic: 'rate limits' }));
      assert.equal(capturedCalls[0].url, 'https://93.184.216.34/v1/topics/rate%20limits?max=2');
      assert.equal(getOut.items.length, 2);
      assert.deepEqual(getOut.items[0], { title: 'Item 1', summary: 'First snippet' });
      assert.deepEqual(getOut.items[1], { title: 'Item 2', summary: 'Fallback snippet' });

      // POST execution: preserves integer type on exact token in JSON body
      const postOut = JSON.parse(await tools[1].execute({ title: 'Outage alert' }));
      assert.equal(capturedCalls[1].method, 'POST');
      assert.deepEqual(JSON.parse(capturedCalls[1].body || '{}'), {
        title: 'Outage alert',
        priority: 1,
      });
      assert.equal(postOut.id, 'issue_99');

      // SSRF blocked cleanly without calling fetch
      const ssrfOut = JSON.parse(await tools[2].execute({}));
      assert.ok(ssrfOut.error.includes('Blocked or invalid URL'));
      assert.equal(capturedCalls.length, 2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('provides web_fetch with HTML stripping + SSRF protection and supports custom tool providers & stage metadata', async () => {
    const htmlText = extractReadableTextFromHtml(
      '<html><head><style>body{}</style><script>alert(1)</script></head><body><h1>Hello</h1><p>World &amp; Docs</p></body></html>'
    );
    assert.equal(htmlText.includes('alert(1)'), false);
    assert.ok(htmlText.includes('Hello'));
    assert.ok(htmlText.includes('World & Docs'));

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('<html><body><h1>Title</h1><p>Clean body text</p></body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })) as typeof fetch;

    try {
      const runtimePorts = createDefaultAgentRuntimePorts();
      const [webFetchTool] = buildWebTools({
        outboundGuard: { assertSafeUrl: assertSafeOutboundUrl },
      });
      const fetched = JSON.parse(await webFetchTool.execute({ url: 'https://93.184.216.34/docs' }));
      assert.ok(fetched.content.includes('Clean body text'));

      const blocked = JSON.parse(
        await webFetchTool.execute({ url: 'http://169.254.169.254/latest/meta-data/' })
      );
      assert.ok(blocked.error.includes('web_fetch failed'));
    } finally {
      globalThis.fetch = origFetch;
    }

    // Custom provider integrates cleanly and exposes metadata to stage-gate
    registerToolProvider('test_provider', () => [
      {
        name: 'crm_lookup',
        domain: 'crm',
        requiresApproval: false,
        description: 'Lookup CRM customer',
        parameters: { type: 'object', properties: {} },
        execute: async () => '{}',
      },
    ]);

    const assembled = buildSessionAndBuiltinTools(
      'sess_yaml_test',
      'default',
      createDefaultAgentRuntimePorts()
    );
    const names = new Set(assembled.map((t) => t.name));
    assert.ok(names.has('web_fetch'));
    assert.ok(names.has('serp_search'));
    assert.ok(names.has('crm_lookup'));

    const domainMap = new Map(
      assembled.filter((t) => t.domain).map((t) => [t.name.toLowerCase(), t.domain!])
    );
    assert.equal(getToolDomain('crm_lookup', domainMap), 'crm');
    assert.equal(getToolDomain('web_fetch', domainMap), 'web');

    const batch = selectSingleStageToolBatch(
      [{ name: 'crm_lookup' }, { name: 'crm_lookup' }, { name: 'web_fetch' }],
      domainMap
    );
    assert.equal(batch.activeBatch.length, 2);
    assert.equal(batch.droppedCount, 1);
  });

  it('rejects path traversal parameters, bounds streaming reads against OOM, and shapes responses purely', async () => {
    const runtimePorts = createDefaultAgentRuntimePorts();

    // 1. Path traversal variants blocked in buildHttpRequest before fetch
    for (const badId of ['..', '.', '../admin', '%2e%2e', 'a/b', 'bad\\seg']) {
      const req = await buildHttpRequest(
        'user_profile',
        { url: 'https://93.184.216.34', method: 'GET', path: '/users/{{id}}/profile' },
        { id: badId },
        'https://93.184.216.34',
        false,
        runtimePorts.outboundGuard
      );
      assert.equal(req.ok, false);
      if (!req.ok) {
        assert.match(req.errorJson, /path traversal is not allowed/);
      }
    }

    // Valid value encodes cleanly and sets default Content-Type only when absent (case-insensitive Headers)
    const postReq = await buildHttpRequest(
      'custom_post',
      {
        url: 'https://93.184.216.34',
        method: 'POST',
        path: '/items/{{id}}',
        headers: { 'content-type': 'application/vnd.api+json' },
        body: { id: '{{id}}' },
      },
      { id: 'item 1' },
      'https://93.184.216.34',
      true,
      runtimePorts.outboundGuard
    );
    assert.equal(postReq.ok, true);
    if (postReq.ok) {
      assert.equal(postReq.url.pathname, '/items/item%201');
      assert.equal(postReq.headers.get('content-type'), 'application/vnd.api+json');
    }

    // 2. Bounded stream reader stops before draining huge streams (anti-OOM)
    let chunksPulled = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(256 * 1024).fill(65)); // 256 KB of 'A' per pull
        if (chunksPulled >= 10) controller.close();
      },
    });
    const bounded = await readBoundedResponseText(new Response(hugeStream), 512 * 1024);
    assert.equal(bounded.truncated, true);
    assert.equal(bounded.text.length, 512 * 1024);
    assert.ok(chunksPulled <= 3);

    // 3. Pure shapeHttpResponse handles projection, limit_param, and response_path without fetch
    const shaped = JSON.parse(
      shapeHttpResponse(
        JSON.stringify({
          data: {
            hits: [
              { title: 'Alpha', snippet: 'One' },
              { title: 'Beta', content: 'Two' },
              { title: 'Gamma', content: 'Three' },
            ],
          },
        }),
        'application/json',
        {
          url: 'https://example.com',
          method: 'GET',
          response_path: 'data.hits',
          limit_param: 'max',
          pick_fields: { name: 'title', desc: 'content|snippet' },
        },
        { query: 'test', max: 2 }
      )
    );
    assert.equal(shaped.query, 'test');
    assert.deepEqual(shaped.hits, [
      { name: 'Alpha', desc: 'One' },
      { name: 'Beta', desc: 'Two' },
    ]);
  });
});
