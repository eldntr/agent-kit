import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  applyToolOverrides,
  clearAppManifestCache,
  DEFAULT_APP_RUNTIME_DEFAULTS,
  getConfigDir,
  loadAppBranding,
  loadAppManifest,
  loadBuiltInToolsConfig,
} from '../../infra/config/app-manifest';
import {
  buildStorageKey,
  DEFAULT_APP_BRANDING,
  normalizeStoragePrefix,
} from '../../shared/app-config';

describe('app-manifest YAML loader', () => {
  afterEach(() => {
    clearAppManifestCache();
  });

  it('resolves CONFIG_DIR relative, absolute, and default paths', () => {
    assert.equal(getConfigDir('/workspace', {}), '/workspace/config');
    assert.equal(
      getConfigDir('/workspace', { CONFIG_DIR: './custom-cfg' }),
      '/workspace/custom-cfg'
    );
    assert.equal(
      getConfigDir('/workspace', { CONFIG_DIR: '/etc/decision-agent' }),
      '/etc/decision-agent'
    );
  });

  it('normalizes storage prefixes and builds storage keys cleanly', () => {
    assert.equal(normalizeStoragePrefix('My-Custom Brand!'), 'my_custom_brand');
    assert.equal(normalizeStoragePrefix('___'), 'decision_agent');
    assert.equal(buildStorageKey('My-App', 'user_id'), 'my_app_user_id');
  });

  it('loads repository config/app.yaml with env placeholder overrides', () => {
    const configDir = getConfigDir(process.cwd(), {});
    const defaultBrand = loadAppBranding(configDir, {});

    assert.equal(defaultBrand.id, 'decision-agent');
    assert.equal(defaultBrand.name, 'Grader');
    assert.equal(defaultBrand.badge, 'AGENT');
    assert.equal(defaultBrand.url, 'http://localhost:3000');
    assert.equal(defaultBrand.openrouterTitle, 'Grader Intelligence');
    assert.equal(defaultBrand.mcpClientName, 'decision-agent');
    assert.equal(defaultBrand.serviceName, 'decision-agent-unified');
    assert.equal(defaultBrand.storagePrefix, 'decision_agent');

    const overridden = loadAppBranding(configDir, {
      APP_NAME: 'QuantPilot',
      APP_URL: 'https://quant.example.com///',
      APP_TITLE: 'QuantPilot Console',
      APP_STORAGE_PREFIX: 'Quant-Pilot',
      OPENROUTER_TITLE: 'QuantPilot AI',
    });

    assert.equal(overridden.name, 'QuantPilot');
    assert.equal(overridden.url, 'https://quant.example.com');
    assert.equal(overridden.title, 'QuantPilot Console');
    assert.equal(overridden.storagePrefix, 'quant_pilot');
    assert.equal(overridden.openrouterTitle, 'QuantPilot AI');
  });

  it('loads runtime default sections from YAML with URL normalization and range fallbacks', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-defaults-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'app.yaml'),
        [
          'app:',
          '  url: "https://custom.example.com///"',
          'llm:',
          '  provider: "openai"',
          '  base_url: "https://gateway.local/v1/"',
          '  default_model: "anthropic/claude-sonnet-4"',
          '  verify_timeout_ms: -50',
          '  max_model_id_length: 200',
          'sandbox:',
          '  default_runtime: python',
          '  timeout_ms: 20000',
          'mcp:',
          '  client_version: "2.1.0"',
          '  cache_ttl_ms: 15000',
          '  connect_timeout_ms: 6000',
          '  verify_timeout_ms: 7000',
          'agent:',
          '  max_context_messages: 40',
          '  max_iterations: 15',
          '  default_temperature: 9.9',
          'compactor:',
          '  max_array_items: 25',
          '  max_string_len: 800',
          '  max_tool_output_chars: 6000',
          'approval:',
          '  always_require_tools:',
          '    - "billing_*"',
          '  never_require_tools:',
          '    - "catalog_*"',
          '  side_effect_verbs: []',
          '  default_for_unknown_tools: true',
          'observability:',
          '  langsmith_tracing: true',
          '  langsmith_project: "custom-ls-project"',
          '  langsmith_endpoint: "https://eu.api.smith.langchain.com/"',
        ].join('\n')
      );

      const { app, defaults } = loadAppManifest(tmpDir, {});
      assert.equal(app.url, 'https://custom.example.com');
      assert.equal(defaults.llm.provider, 'openai');
      assert.equal(defaults.llm.baseUrl, 'https://gateway.local/v1');
      assert.equal(defaults.llm.defaultModel, 'anthropic/claude-sonnet-4');
      assert.equal(defaults.llm.verifyTimeoutMs, DEFAULT_APP_RUNTIME_DEFAULTS.llm.verifyTimeoutMs);
      assert.equal(defaults.llm.maxModelIdLength, 200);
      assert.equal(defaults.sandbox.defaultRuntime, 'python');
      assert.equal(defaults.sandbox.timeoutMs, 20000);
      assert.equal(defaults.mcp.clientVersion, '2.1.0');
      assert.equal(defaults.mcp.cacheTtlMs, 15000);
      assert.equal(defaults.mcp.connectTimeoutMs, 6000);
      assert.equal(defaults.mcp.verifyTimeoutMs, 7000);
      assert.equal(defaults.agent.maxContextMessages, 40);
      assert.equal(defaults.agent.maxIterations, 15);
      assert.equal(
        defaults.agent.defaultTemperature,
        DEFAULT_APP_RUNTIME_DEFAULTS.agent.defaultTemperature
      );
      assert.equal(defaults.compactor.maxArrayItems, 25);
      assert.equal(defaults.compactor.maxStringFieldLen, 800);
      assert.equal(defaults.compactor.maxToolOutputChars, 6000);
      assert.deepEqual(defaults.approval.alwaysRequireTools, ['billing_*']);
      assert.deepEqual(defaults.approval.neverRequireTools, ['catalog_*']);
      assert.deepEqual(defaults.approval.sideEffectVerbs, []);
      assert.equal(defaults.approval.defaultForUnknownTools, true);
      assert.equal(defaults.observability.langsmithTracing, true);
      assert.equal(defaults.observability.langsmithProject, 'custom-ls-project');
      assert.equal(defaults.observability.langsmithEndpoint, 'https://eu.api.smith.langchain.com');

      const repoManifest = loadAppManifest(getConfigDir(process.cwd(), {}), {});
      assert.equal(repoManifest.defaults.llm.provider, 'openrouter');
      assert.equal(repoManifest.defaults.observability.langsmithProject, 'agent-kit');
      assert.deepEqual(repoManifest.defaults.approval.alwaysRequireTools, []);
      assert.equal(repoManifest.defaults.approval.defaultForUnknownTools, false);
      assert.ok(repoManifest.defaults.approval.sideEffectVerbs.includes('create'));
      assert.equal(repoManifest.defaults.approval.sideEffectVerbs.includes('trade'), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('falls back cleanly to neutral DEFAULT_APP_BRANDING when missing or malformed', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-manifest-test-'));
    try {
      assert.deepEqual(loadAppBranding(tmpDir, {}), DEFAULT_APP_BRANDING);

      fs.writeFileSync(path.join(tmpDir, 'app.yaml'), '::: [invalid yaml');
      assert.deepEqual(loadAppBranding(tmpDir, {}), DEFAULT_APP_BRANDING);

      fs.writeFileSync(
        path.join(tmpDir, 'app.yaml'),
        [
          'app:',
          '  id: research-copilot',
          '  name: "${CUSTOM_BRAND:-Atlas}"',
          '  badge: RESEARCH',
          '  storage_prefix: Atlas-App',
        ].join('\n')
      );

      const custom = loadAppBranding(tmpDir, { CUSTOM_BRAND: 'Orion' });
      assert.equal(custom.id, 'research-copilot');
      assert.equal(custom.name, 'Orion');
      assert.equal(custom.badge, 'RESEARCH');
      assert.equal(custom.storagePrefix, 'atlas_app');
      assert.equal(custom.title, DEFAULT_APP_BRANDING.title);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('loads repository config/tools.yaml and applies overrides immutably without breaking schemas', () => {
    const configDir = getConfigDir(process.cwd(), {});
    const repoTools = loadBuiltInToolsConfig(configDir, {});

    for (const toolName of [
      'activate_skill',
      'remember_in_session',
      'forget_in_session',
      'save_user_memory',
      'search_user_memory',
      'delete_user_memory',
      'manage_todos',
      'run_linux_sandbox',
      'run_python_sandbox',
      'save_session_file',
      'serp_search',
      'delegate_subagent',
    ]) {
      assert.ok(repoTools[toolName], `Expected ${toolName} in config/tools.yaml`);
      assert.equal(repoTools[toolName].enabled, true);
    }

    assert.equal(repoTools.run_linux_sandbox.requires_approval, true);
    assert.equal(repoTools.run_python_sandbox.requires_approval, true);
    assert.equal(repoTools.serp_search.requires_approval, false);

    interface TestToolDef {
      name: string;
      description: string;
      parameters: {
        type: 'object';
        properties: Record<string, { type: string; description: string }>;
        required: string[];
      };
    }

    const baseTools: TestToolDef[] = [
      {
        name: 'activate_skill',
        description: 'Default skill description',
        parameters: {
          type: 'object',
          properties: {
            skill_name: {
              type: 'string',
              description: 'Default param description',
            },
          },
          required: ['skill_name'],
        },
      },
      {
        name: 'serp_search',
        description: 'Default serp description',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Original query desc' },
          },
          required: ['query'],
        },
      },
    ];

    const overridden = applyToolOverrides(baseTools, {
      activate_skill: {
        enabled: true,
        description: 'Custom SOP loader for general research.',
        parameters: {
          skill_name: { description: 'Research SOP slug.' },
          nonexistent_param: { description: 'Should be ignored safely.' },
        },
      },
      serp_search: {
        enabled: false,
        description: 'Disabled search',
      },
    });

    assert.equal(overridden.length, 1);
    assert.equal(overridden[0].name, 'activate_skill');
    assert.equal(overridden[0].description, 'Custom SOP loader for general research.');
    assert.equal(overridden[0].parameters.properties.skill_name?.description, 'Research SOP slug.');
    assert.equal(overridden[0].parameters.properties.skill_name?.type, 'string');
    assert.deepEqual(overridden[0].parameters.required, ['skill_name']);
    assert.equal('nonexistent_param' in overridden[0].parameters.properties, false);

    // Original inputs must remain unmutated
    assert.equal(baseTools[0].description, 'Default skill description');
    assert.equal(
      baseTools[0].parameters.properties.skill_name?.description,
      'Default param description'
    );
  });

  it('returns empty tools config when tools.yaml is missing or malformed', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tools-manifest-'));
    try {
      assert.deepEqual(loadBuiltInToolsConfig(tmpDir, {}), {});

      fs.writeFileSync(path.join(tmpDir, 'tools.yaml'), '- not a mapping');
      assert.deepEqual(loadBuiltInToolsConfig(tmpDir, {}), {});
      fs.rmSync(path.join(tmpDir, 'tools.yaml'));

      fs.writeFileSync(
        path.join(tmpDir, 'tools.yml'),
        ['activate_skill:', '  enabled: false', '  description: Disabled in test'].join('\n')
      );
      const loaded = loadBuiltInToolsConfig(tmpDir, {});
      assert.equal(loaded.activate_skill?.enabled, false);
      assert.equal(loaded.activate_skill?.description, 'Disabled in test');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
