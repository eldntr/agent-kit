import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadConfig } from '../../system/config/env';

describe('runtime config loader', () => {
  it('loads all default values cleanly from empty env and repository app.yaml', () => {
    const cfg = loadConfig({});

    assert.equal(cfg.app.id, 'decision-agent');
    assert.equal(cfg.app.name, 'Grader');
    assert.equal(cfg.app.url, 'http://localhost:3000');
    assert.equal(cfg.app.storagePrefix, 'decision_agent');

    assert.equal(cfg.llm.openrouterModel, 'deepseek/deepseek-chat');
    assert.equal(cfg.llm.openrouterBaseUrl, 'https://openrouter.ai/api/v1');
    assert.equal(cfg.llm.openrouterReferer, 'http://localhost:3000');
    assert.equal(cfg.llm.openrouterTitle, 'Grader Intelligence');
    assert.equal(cfg.llm.verifyTimeoutMs, 12000);
    assert.equal(cfg.llm.maxModelIdLength, 160);

    assert.equal(cfg.db.mongoUri, 'mongodb://127.0.0.1:27017');
    assert.equal(cfg.db.databaseName, 'decision_agent');

    assert.equal(cfg.sandbox.defaultRuntime, 'bash');
    assert.equal(cfg.sandbox.timeoutMs, 30000);
    assert.equal(cfg.sandbox.apiToken, '');

    assert.equal(cfg.mcp.clientName, 'decision-agent');
    assert.equal(cfg.mcp.cacheTtlMs, 60000);
    assert.equal(cfg.mcp.connectTimeoutMs, 4500);
    assert.equal(cfg.mcp.verifyTimeoutMs, 5000);

    assert.equal(cfg.agent.maxContextMessages, 20);
    assert.equal(cfg.agent.maxContextTokens, 24000);
    assert.equal(cfg.agent.compactKeepRecent, 8);
    assert.equal(cfg.agent.maxIterations, 25);
    assert.equal(cfg.agent.defaultTemperature, 0.3);
    assert.equal(cfg.agent.defaultApprovalMode, 'side_effects');

    assert.ok(cfg.llm.fallbackModels.length >= 1);
    assert.equal(cfg.llm.maxRetries, 2);
    assert.equal(cfg.llm.retryBaseDelayMs, 800);

    assert.equal(cfg.auth.requireLogin, false);
    assert.ok(cfg.auth.sessionSecret.length >= 16);
    assert.ok(cfg.auth.sessionTtlSeconds > 0);

    assert.equal(cfg.scheduler.enabled, true);
    assert.equal(cfg.scheduler.tickIntervalMs, 60000);

    assert.equal(cfg.compactor.maxArrayItems, 15);
    assert.equal(cfg.compactor.maxStringFieldLen, 1200);
    assert.equal(cfg.compactor.maxToolOutputChars, 4000);
  });

  it('normalizes trailing slashes, reads canonical env keys, and falls back to neutral defaults if CONFIG_DIR has no app.yaml', () => {
    const emptyConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'no-cfg-'));
    try {
      const neutralCfg = loadConfig({
        CONFIG_DIR: emptyConfigDir,
      });
      assert.equal(neutralCfg.app.name, 'Decision Agent');
      assert.equal(neutralCfg.app.id, 'decision-agent');
      assert.equal(neutralCfg.llm.openrouterTitle, 'Decision Agent');
      assert.equal(neutralCfg.mcp.clientName, 'decision-agent');
    } finally {
      fs.rmSync(emptyConfigDir, { recursive: true, force: true });
    }

    const customConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yaml-cfg-'));
    try {
      fs.writeFileSync(
        path.join(customConfigDir, 'app.yaml'),
        [
          'app:',
          '  id: custom-agent',
          '  url: "https://yaml.example.com/"',
          'llm:',
          '  base_url: "https://yaml-llm.local/v1/"',
          '  default_model: "openai/gpt-4o-mini"',
          'agent:',
          '  max_context_messages: 35',
          '  default_temperature: 0.7',
        ].join('\n')
      );

      const fromYaml = loadConfig({ CONFIG_DIR: customConfigDir });
      assert.equal(fromYaml.app.url, 'https://yaml.example.com');
      assert.equal(fromYaml.llm.openrouterReferer, 'https://yaml.example.com');
      assert.equal(fromYaml.llm.openrouterBaseUrl, 'https://yaml-llm.local/v1');
      assert.equal(fromYaml.llm.openrouterModel, 'openai/gpt-4o-mini');
      assert.equal(fromYaml.agent.maxContextMessages, 35);
      assert.equal(fromYaml.agent.defaultTemperature, 0.7);

      const envPrecedence = loadConfig({
        CONFIG_DIR: customConfigDir,
        OPENROUTER_BASE_URL: 'https://env-llm.local/v1///',
        OPENROUTER_REFERER: 'https://env-referer.local/',
        MAX_CONTEXT_MESSAGES: '12',
        DEFAULT_TEMPERATURE: '0.2',
      });
      assert.equal(envPrecedence.llm.openrouterBaseUrl, 'https://env-llm.local/v1');
      assert.equal(
        envPrecedence.llm.openrouterReferer,
        'https://env-referer.local'
      );
      assert.equal(envPrecedence.agent.maxContextMessages, 12);
      assert.equal(envPrecedence.agent.defaultTemperature, 0.2);
    } finally {
      fs.rmSync(customConfigDir, { recursive: true, force: true });
    }

    const cfg = loadConfig({
      APP_NAME: 'CustomAgent',
      OPENROUTER_TITLE: 'Env Override Title',
      MCP_CLIENT_NAME: 'custom-mcp-client',
      OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1///',
      OPENROUTER_REFERER: 'http://app.local:3000/',
      SANDBOX_DEFAULT_RUNTIME: 'python',
      SANDBOX_TIMEOUT_MS: '45000',
      SANDBOX_API_TOKEN: 'tok_secret',
    });

    assert.equal(cfg.app.name, 'CustomAgent');
    assert.equal(cfg.llm.openrouterTitle, 'Env Override Title');
    assert.equal(cfg.mcp.clientName, 'custom-mcp-client');
    assert.equal(cfg.llm.openrouterBaseUrl, 'https://openrouter.ai/api/v1');
    assert.equal(cfg.llm.openrouterReferer, 'http://app.local:3000');
    assert.equal(cfg.sandbox.defaultRuntime, 'python');
    assert.equal(cfg.sandbox.timeoutMs, 45000);
    assert.equal(cfg.sandbox.apiToken, 'tok_secret');
  });

  it('validates numeric overrides and falls back safely on invalid or out-of-range inputs', () => {
    const valid = loadConfig({
      MODEL_VERIFY_TIMEOUT_MS: '15000',
      MAX_CONTEXT_MESSAGES: '30',
      DEFAULT_TEMPERATURE: '0.6',
    });

    assert.equal(valid.llm.verifyTimeoutMs, 15000);
    assert.equal(valid.agent.maxContextMessages, 30);
    assert.equal(valid.agent.defaultTemperature, 0.6);

    const invalid = loadConfig({
      MODEL_VERIFY_TIMEOUT_MS: '-100',
      MAX_CONTEXT_MESSAGES: '10abc',
      DEFAULT_TEMPERATURE: '9.9',
      MCP_CACHE_TTL_MS: 'not-a-number',
    });

    assert.equal(invalid.llm.verifyTimeoutMs, 12000);
    assert.equal(invalid.agent.maxContextMessages, 20);
    assert.equal(invalid.agent.defaultTemperature, 0.3);
    assert.equal(invalid.mcp.cacheTtlMs, 60000);
  });
});
