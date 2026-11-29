import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  getSeedsDir,
  loadAutomationSeeds,
  loadMcpServerSeeds,
  loadModelSeeds,
  loadServiceSeeds,
  resolveEnvTemplates,
  type SeedEnv,
} from '../../system/db/seed-loader';

describe('seed-loader', () => {
  it('resolves ${VAR} and ${VAR:-fallback} placeholders across nested structures', () => {
    const env: SeedEnv = {
      API_HOST: 'http://internal-host:9000',
      EMPTY_VAL: '',
    };

    const input = {
      url: '${API_HOST}/sse',
      fallbackUrl: '${MISSING_VAR:-http://localhost:18001/mcp/sse}',
      emptyFallback: '${EMPTY_VAL:-fallback_value}',
      missingNoDefault: '${NO_DEFAULT_VAR}',
      nestedList: ['${API_HOST}/v1', 42, true, null],
    };

    const resolved = resolveEnvTemplates(input, env);
    assert.equal(resolved.url, 'http://internal-host:9000/sse');
    assert.equal(resolved.fallbackUrl, 'http://localhost:18001/mcp/sse');
    assert.equal(resolved.emptyFallback, 'fallback_value');
    assert.equal(resolved.missingNoDefault, '');
    assert.deepEqual(resolved.nestedList, [
      'http://internal-host:9000/v1',
      42,
      true,
      null,
    ]);
  });

  it('resolves SEEDS_DIR and loads repository JSON seeds with env overrides', () => {
    assert.equal(
      getSeedsDir('/workspace', { SEEDS_DIR: './custom-seeds' }),
      '/workspace/custom-seeds'
    );
    assert.equal(
      getSeedsDir('/workspace', { SEEDS_DIR: '/etc/app-seeds' }),
      '/etc/app-seeds'
    );

    const seedsDir = getSeedsDir(process.cwd(), {});

    assert.equal(
      fs.existsSync(path.join(seedsDir, 'prompts', 'system_prompt.md')),
      true
    );
    assert.equal(
      fs.existsSync(path.join(seedsDir, 'skills', 'signal_analysis.md')),
      true
    );

    const defaultModels = loadModelSeeds(seedsDir, {});
    assert.equal(defaultModels.length, 6);
    assert.equal(defaultModels[0].model_id, 'deepseek/deepseek-chat');
    assert.equal(defaultModels[0].is_default, true);
    assert.equal(
      defaultModels.every((m) => m.provider === 'openrouter'),
      true
    );
    assert.equal(
      defaultModels.some((m) => m.model_id === 'inclusionai/ling-3.0-flash'),
      true
    );

    const defaultAutomations = loadAutomationSeeds(seedsDir, {});
    assert.equal(defaultAutomations.length, 2);
    assert.equal(defaultAutomations[0].model, 'deepseek/deepseek-chat');
    assert.equal(defaultAutomations[1].model, 'deepseek/deepseek-chat');

    const defaultServices = loadServiceSeeds(seedsDir, {});
    assert.equal(defaultServices.length, 4);
    assert.deepEqual(
      defaultServices.map((s) => [s.name, s.url, s.timeout_ms]),
      [
        ['serp', 'http://localhost:18003', 10000],
        ['foreman', 'http://localhost:3001/api/decisions', 8000],
        [
          'binance_public_api',
          'https://data-api.binance.vision/api/v3',
          5000,
        ],
        ['sandbox', 'http://localhost:18006', 30000],
      ]
    );
    assert.equal(defaultServices[0].default_limit, 5);

    const defaultMcps = loadMcpServerSeeds(seedsDir, {});
    assert.equal(defaultMcps.length, 2);
    assert.deepEqual(
      defaultMcps.map((m) => [m.name, m.url]),
      [
        ['luxquant', 'http://localhost:18001/mcp/sse'],
        ['binance', 'http://localhost:18004/mcp/sse'],
      ]
    );

    const customEnv: SeedEnv = {
      LUXQUANT_MCP_URL: 'http://luxquant-service:18001/mcp/sse',
      BINANCE_MCP_URL: 'http://binance-service:18004/mcp/sse',
      SERP_BASE_URL: 'http://serp-service:18003///',
      FOREMAN_DECISIONS_URL: 'http://foreman-service:3001/api/decisions/',
      BINANCE_PUBLIC_API_BASE_URL: 'https://binance.example.com/api/v3/',
      SANDBOX_SERVICE_URL: 'http://sandbox-service:18006///',
      OPENROUTER_MODEL: 'anthropic/claude-sonnet-4',
    };
    const overriddenMcps = loadMcpServerSeeds(seedsDir, customEnv);
    assert.deepEqual(
      overriddenMcps.map((m) => [m.name, m.url]),
      [
        ['luxquant', 'http://luxquant-service:18001/mcp/sse'],
        ['binance', 'http://binance-service:18004/mcp/sse'],
      ]
    );

    const overriddenServices = loadServiceSeeds(seedsDir, customEnv);
    assert.deepEqual(
      overriddenServices.map((s) => [s.name, s.url]),
      [
        ['serp', 'http://serp-service:18003'],
        ['foreman', 'http://foreman-service:3001/api/decisions'],
        ['binance_public_api', 'https://binance.example.com/api/v3'],
        ['sandbox', 'http://sandbox-service:18006'],
      ]
    );

    const automations = loadAutomationSeeds(seedsDir, customEnv);
    assert.equal(automations.length, 2);
    assert.equal(automations[0].slug, 'signal-decision');
    assert.equal(automations[0].model, 'anthropic/claude-sonnet-4');
    assert.equal(automations[1].slug, 'market-scanner');
    assert.equal(automations[1].output_mode, 'full');
  });

  it('supports modular seed subdirectories, deduplication, header pruning, and malformed JSON tolerance', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-seeds-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'mcp-servers'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'automations'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'services'), { recursive: true });

      fs.writeFileSync(
        path.join(tmpDir, 'mcp-servers.json'),
        JSON.stringify([
          {
            name: 'Alpha',
            url: 'http://old-alpha:8000/sse',
          },
          {
            name: 'beta',
            url: 'http://beta:8000/sse',
            headers: {
              Authorization: '${EMPTY_TOKEN:-}',
              'X-Api-Key': '${STATIC_KEY:-secret-key}',
            },
          },
          {
            name: 'disabled_empty_url',
            url: '${UNSET_URL}',
          },
        ])
      );

      fs.writeFileSync(
        path.join(tmpDir, 'mcp-servers', '01-override.json'),
        JSON.stringify({
          name: 'alpha',
          url: 'http://new-alpha:8000/mcp',
          transport: 'streamable_http',
          headers: {
            Authorization: '${EMPTY_TOKEN:-}',
          },
        })
      );

      fs.writeFileSync(
        path.join(tmpDir, 'mcp-servers', '02-broken.json'),
        '{ invalid json'
      );

      fs.writeFileSync(
        path.join(tmpDir, 'services.json'),
        JSON.stringify([
          {
            name: 'SERP',
            url: 'http://old-serp:18003/',
            timeout_ms: 9000,
            default_limit: 4,
          },
          {
            name: 'missing_url',
            url: '',
          },
        ])
      );

      fs.writeFileSync(
        path.join(tmpDir, 'services', '01-override.json'),
        JSON.stringify({
          name: 'serp',
          label: 'Custom SERP',
          url: 'http://new-serp:18003///',
          timeout_ms: 12000,
          default_limit: 8,
        })
      );

      fs.writeFileSync(
        path.join(tmpDir, 'automations.json'),
        JSON.stringify([
          {
            name: 'Portfolio Watch',
            output_mode: 'text',
            allowed_tools: ['binance_get_price', '  '],
          },
        ])
      );

      fs.writeFileSync(
        path.join(tmpDir, 'automations', '01-extra.json'),
        JSON.stringify([
          {
            name: 'Risk Audit',
            slug: 'risk-audit',
            temperature: 0.1,
          },
        ])
      );

      const mcps = loadMcpServerSeeds(tmpDir, {});
      assert.equal(mcps.length, 2);
      assert.equal(mcps[0].name, 'alpha');
      assert.equal(mcps[0].url, 'http://new-alpha:8000/mcp');
      assert.equal(mcps[0].transport, 'streamable_http');
      assert.equal(mcps[0].headers, undefined);
      assert.equal(mcps[1].name, 'beta');
      assert.deepEqual(mcps[1].headers, { 'X-Api-Key': 'secret-key' });

      const services = loadServiceSeeds(tmpDir, {});
      assert.equal(services.length, 1);
      assert.equal(services[0].name, 'serp');
      assert.equal(services[0].label, 'Custom SERP');
      assert.equal(services[0].url, 'http://new-serp:18003');
      assert.equal(services[0].timeout_ms, 12000);
      assert.equal(services[0].default_limit, 8);

      const autos = loadAutomationSeeds(tmpDir, {});
      assert.equal(autos.length, 2);
      assert.equal(autos[0].slug, 'portfolio-watch');
      assert.equal(autos[0].id, 'auto_portfolio_watch');
      assert.deepEqual(autos[0].allowed_tools, ['binance_get_price']);
      assert.equal(autos[1].slug, 'risk-audit');
      assert.equal(autos[1].temperature, 0.1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports modular models directory overrides and whitespace rejection', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-models-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'models'), { recursive: true });

      fs.writeFileSync(
        path.join(tmpDir, 'models.json'),
        JSON.stringify([
          {
            model_id: 'openai/gpt-4o-mini',
            label: 'Old Label',
          },
          {
            model_id: 'bad model id',
            label: 'Invalid With Spaces',
          },
          {
            model_id: '${EMPTY_MODEL:-}',
            label: 'Empty Resolved',
          },
        ])
      );

      fs.writeFileSync(
        path.join(tmpDir, 'models', '01-custom.json'),
        JSON.stringify([
          {
            model_id: 'openai/gpt-4o-mini',
            label: 'GPT-4o Mini',
          },
          {
            model_id: '${CUSTOM_MODEL_ID:-mistralai/mistral-large}',
            label: 'Env Template Model',
          },
          {
            model_id: 'google/gemini-2.5-pro',
          },
        ])
      );

      const models = loadModelSeeds(tmpDir, {
        CUSTOM_MODEL_ID: 'anthropic/claude-sonnet-4',
      });
      assert.equal(models.length, 3);
      assert.equal(models[0].model_id, 'openai/gpt-4o-mini');
      assert.equal(models[0].label, 'GPT-4o Mini');
      assert.equal(models[0].provider, 'openrouter');
      assert.equal(models[1].model_id, 'anthropic/claude-sonnet-4');
      assert.equal(models[1].provider, 'openrouter');
      assert.equal(models[2].model_id, 'google/gemini-2.5-pro');
      assert.equal(models[2].provider, 'openrouter');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
