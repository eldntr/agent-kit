import fs from 'node:fs';
import { type ApprovalPolicyConfig, DEFAULT_APPROVAL_POLICY } from '../../shared/approval-policy';
import {
  DEFAULT_APP_BRANDING,
  normalizeStoragePrefix,
  type AppBrandingConfig,
} from '../../shared/app-config';
import {
  type CachedManifest,
  getConfigDir,
  isPlainObject,
  type ManifestEnv,
  optionalNonEmptyString,
  parseYamlFile,
  readYamlBool,
  readYamlFloat,
  readYamlInt,
  readYamlStringArray,
  readYamlText,
  readYamlUrl,
  resolveYamlFile,
  warnOnce,
} from './yaml-utils';

export type ManifestApprovalMode = 'off' | 'side_effects' | 'all';
export type ManifestLlmProvider = 'openrouter' | 'openai' | 'anthropic' | 'google';

export interface AppRuntimeDefaults {
  readonly llm: {
    readonly provider: ManifestLlmProvider;
    readonly baseUrl: string;
    readonly defaultModel: string;
    readonly fallbackModels: ReadonlyArray<string>;
    readonly verifyTimeoutMs: number;
    readonly maxModelIdLength: number;
    readonly maxRetries: number;
    readonly retryBaseDelayMs: number;
  };
  readonly sandbox: {
    readonly defaultRuntime: 'bash' | 'python';
    readonly timeoutMs: number;
  };
  readonly mcp: {
    readonly clientVersion: string;
    readonly cacheTtlMs: number;
    readonly connectTimeoutMs: number;
    readonly verifyTimeoutMs: number;
  };
  readonly agent: {
    readonly maxContextMessages: number;
    readonly maxContextTokens: number;
    readonly compactKeepRecent: number;
    readonly maxIterations: number;
    readonly subagentMaxIterations: number;
    readonly subagentMaxDepth: number;
    readonly maxTemperature: number;
    readonly defaultTemperature: number;
    readonly defaultApprovalMode: ManifestApprovalMode;
  };
  readonly scheduler: {
    readonly enabled: boolean;
    readonly tickIntervalMs: number;
  };
  readonly compactor: {
    readonly maxArrayItems: number;
    readonly maxStringFieldLen: number;
    readonly maxToolOutputChars: number;
  };
  readonly approval: ApprovalPolicyConfig;
  readonly observability: {
    readonly langsmithTracing: boolean;
    readonly langsmithProject: string;
    readonly langsmithEndpoint: string;
  };
}

export interface AppManifest {
  readonly app: AppBrandingConfig;
  readonly defaults: AppRuntimeDefaults;
}

export const DEFAULT_APP_RUNTIME_DEFAULTS: AppRuntimeDefaults = {
  llm: {
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    fallbackModels: ['google/gemini-2.0-flash-001', 'meta-llama/llama-3.3-70b-instruct'],
    verifyTimeoutMs: 12000,
    maxModelIdLength: 160,
    maxRetries: 2,
    retryBaseDelayMs: 800,
  },
  sandbox: {
    defaultRuntime: 'bash',
    timeoutMs: 30000,
  },
  mcp: {
    clientVersion: '1.0.0',
    cacheTtlMs: 60000,
    connectTimeoutMs: 4500,
    verifyTimeoutMs: 5000,
  },
  agent: {
    maxContextMessages: 20,
    maxContextTokens: 24000,
    compactKeepRecent: 8,
    maxIterations: 25,
    subagentMaxIterations: 8,
    subagentMaxDepth: 1,
    maxTemperature: 1.5,
    defaultTemperature: 0.3,
    defaultApprovalMode: 'side_effects',
  },
  scheduler: {
    enabled: true,
    tickIntervalMs: 60000,
  },
  compactor: {
    maxArrayItems: 15,
    maxStringFieldLen: 1200,
    maxToolOutputChars: 4000,
  },
  approval: DEFAULT_APPROVAL_POLICY,
  observability: {
    langsmithTracing: false,
    langsmithProject: 'agent-kit',
    langsmithEndpoint: 'https://api.smith.langchain.com',
  },
};

let cachedBranding: CachedManifest<AppBrandingConfig> | null = null;

export function clearBrandingManifestCache(): void {
  cachedBranding = null;
}

/**
 * Loads application branding and declarative runtime defaults from `config/app.yaml`
 * with `${VAR:-fallback}` template expansion and neutral fallbacks.
 */
export function loadAppManifest(
  configDir = getConfigDir(),
  env: ManifestEnv = process.env
): AppManifest {
  const filePath = resolveYamlFile(configDir, 'app');
  if (!filePath) {
    warnOnce(
      `missing:${configDir}:app`,
      `[Config] No app.yaml found in ${configDir}; using neutral defaults.`
    );
    return {
      app: DEFAULT_APP_BRANDING,
      defaults: DEFAULT_APP_RUNTIME_DEFAULTS,
    };
  }

  const parsed = parseYamlFile(filePath, env);
  if (!parsed) {
    return {
      app: DEFAULT_APP_BRANDING,
      defaults: DEFAULT_APP_RUNTIME_DEFAULTS,
    };
  }

  const appSection = isPlainObject(parsed.app) ? parsed.app : parsed;
  const rawPrefix = optionalNonEmptyString(appSection.storage_prefix);
  const app: AppBrandingConfig = {
    id: readYamlText(appSection.id, DEFAULT_APP_BRANDING.id),
    name: readYamlText(appSection.name, DEFAULT_APP_BRANDING.name),
    badge: readYamlText(appSection.badge, DEFAULT_APP_BRANDING.badge),
    url: readYamlUrl(appSection.url, DEFAULT_APP_BRANDING.url),
    title: readYamlText(appSection.title, DEFAULT_APP_BRANDING.title),
    subtitle: readYamlText(appSection.subtitle, DEFAULT_APP_BRANDING.subtitle),
    description: readYamlText(appSection.description, DEFAULT_APP_BRANDING.description),
    openrouterTitle: readYamlText(
      appSection.openrouter_title,
      DEFAULT_APP_BRANDING.openrouterTitle
    ),
    mcpClientName: readYamlText(appSection.mcp_client_name, DEFAULT_APP_BRANDING.mcpClientName),
    serviceName: readYamlText(appSection.service_name, DEFAULT_APP_BRANDING.serviceName),
    sandboxLabel: readYamlText(appSection.sandbox_label, DEFAULT_APP_BRANDING.sandboxLabel),
    chartAlt: readYamlText(appSection.chart_alt, DEFAULT_APP_BRANDING.chartAlt),
    storagePrefix: rawPrefix
      ? normalizeStoragePrefix(rawPrefix)
      : DEFAULT_APP_BRANDING.storagePrefix,
    suggestedPrompts: readYamlStringArray(
      appSection.suggested_prompts,
      DEFAULT_APP_BRANDING.suggestedPrompts
    ),
  };

  const llmSec = isPlainObject(parsed.llm) ? parsed.llm : {};
  const sandboxSec = isPlainObject(parsed.sandbox) ? parsed.sandbox : {};
  const mcpSec = isPlainObject(parsed.mcp) ? parsed.mcp : {};
  const agentSec = isPlainObject(parsed.agent) ? parsed.agent : {};
  const schedulerSec = isPlainObject(parsed.scheduler) ? parsed.scheduler : {};
  const compactorSec = isPlainObject(parsed.compactor) ? parsed.compactor : {};
  const approvalSec = isPlainObject(parsed.approval) ? parsed.approval : {};
  const obsSec = isPlainObject(parsed.observability) ? parsed.observability : {};

  const rawProvider = optionalNonEmptyString(llmSec.provider)?.toLowerCase();
  const llmProvider: ManifestLlmProvider =
    rawProvider === 'openai' ||
    rawProvider === 'anthropic' ||
    rawProvider === 'google' ||
    rawProvider === 'openrouter'
      ? rawProvider
      : DEFAULT_APP_RUNTIME_DEFAULTS.llm.provider;

  const rawDefaultRuntime = optionalNonEmptyString(sandboxSec.default_runtime)?.toLowerCase();
  const sandboxDefaultRuntime: 'bash' | 'python' =
    rawDefaultRuntime === 'python'
      ? 'python'
      : rawDefaultRuntime === 'bash'
        ? 'bash'
        : DEFAULT_APP_RUNTIME_DEFAULTS.sandbox.defaultRuntime;

  const rawApproval = optionalNonEmptyString(agentSec.default_approval_mode)?.toLowerCase();
  const defaultApprovalMode: ManifestApprovalMode =
    rawApproval === 'off' || rawApproval === 'all' || rawApproval === 'side_effects'
      ? rawApproval
      : DEFAULT_APP_RUNTIME_DEFAULTS.agent.defaultApprovalMode;

  const d = DEFAULT_APP_RUNTIME_DEFAULTS;
  const maxAgentTemperature = readYamlFloat(agentSec.max_temperature, d.agent.maxTemperature, 0, 2);
  const defaults: AppRuntimeDefaults = {
    llm: {
      provider: llmProvider,
      baseUrl: readYamlUrl(llmSec.base_url, d.llm.baseUrl),
      defaultModel: readYamlText(llmSec.default_model, d.llm.defaultModel),
      fallbackModels: readYamlStringArray(llmSec.fallback_models, d.llm.fallbackModels),
      verifyTimeoutMs: readYamlInt(llmSec.verify_timeout_ms, d.llm.verifyTimeoutMs, 1000),
      maxModelIdLength: readYamlInt(llmSec.max_model_id_length, d.llm.maxModelIdLength, 16),
      maxRetries: readYamlInt(llmSec.max_retries, d.llm.maxRetries, 0),
      retryBaseDelayMs: readYamlInt(llmSec.retry_base_delay_ms, d.llm.retryBaseDelayMs, 100),
    },
    sandbox: {
      defaultRuntime: sandboxDefaultRuntime,
      timeoutMs: readYamlInt(sandboxSec.timeout_ms, d.sandbox.timeoutMs, 1000),
    },
    mcp: {
      clientVersion: readYamlText(mcpSec.client_version, d.mcp.clientVersion),
      cacheTtlMs: readYamlInt(mcpSec.cache_ttl_ms, d.mcp.cacheTtlMs, 0),
      connectTimeoutMs: readYamlInt(mcpSec.connect_timeout_ms, d.mcp.connectTimeoutMs, 500),
      verifyTimeoutMs: readYamlInt(mcpSec.verify_timeout_ms, d.mcp.verifyTimeoutMs, 500),
    },
    agent: {
      maxContextMessages: readYamlInt(agentSec.max_context_messages, d.agent.maxContextMessages, 1),
      maxContextTokens: readYamlInt(agentSec.max_context_tokens, d.agent.maxContextTokens, 1000),
      compactKeepRecent: readYamlInt(agentSec.compact_keep_recent, d.agent.compactKeepRecent, 2),
      maxIterations: readYamlInt(agentSec.max_iterations, d.agent.maxIterations, 1),
      subagentMaxIterations: readYamlInt(
        agentSec.subagent_max_iterations,
        d.agent.subagentMaxIterations,
        1
      ),
      subagentMaxDepth: readYamlInt(agentSec.subagent_max_depth, d.agent.subagentMaxDepth, 0),
      maxTemperature: maxAgentTemperature,
      defaultTemperature: readYamlFloat(
        agentSec.default_temperature,
        d.agent.defaultTemperature,
        0,
        maxAgentTemperature
      ),
      defaultApprovalMode,
    },
    scheduler: {
      enabled: readYamlBool(schedulerSec.enabled, d.scheduler.enabled),
      tickIntervalMs: readYamlInt(schedulerSec.tick_interval_ms, d.scheduler.tickIntervalMs, 5000),
    },
    compactor: {
      maxArrayItems: readYamlInt(compactorSec.max_array_items, d.compactor.maxArrayItems, 1),
      maxStringFieldLen: readYamlInt(
        compactorSec.max_string_len,
        d.compactor.maxStringFieldLen,
        100
      ),
      maxToolOutputChars: readYamlInt(
        compactorSec.max_tool_output_chars,
        d.compactor.maxToolOutputChars,
        500
      ),
    },
    approval: {
      alwaysRequireTools: readYamlStringArray(
        approvalSec.always_require_tools,
        d.approval.alwaysRequireTools
      ),
      neverRequireTools: readYamlStringArray(
        approvalSec.never_require_tools,
        d.approval.neverRequireTools
      ),
      sideEffectVerbs: readYamlStringArray(
        approvalSec.side_effect_verbs,
        d.approval.sideEffectVerbs
      ),
      defaultForUnknownTools: readYamlBool(
        approvalSec.default_for_unknown_tools,
        d.approval.defaultForUnknownTools
      ),
    },
    observability: {
      langsmithTracing: readYamlBool(obsSec.langsmith_tracing, d.observability.langsmithTracing),
      langsmithProject: readYamlText(obsSec.langsmith_project, d.observability.langsmithProject),
      langsmithEndpoint: readYamlUrl(obsSec.langsmith_endpoint, d.observability.langsmithEndpoint),
    },
  };

  return { app, defaults };
}

/**
 * Loads application branding and instance metadata from `config/app.yaml`.
 */
export function loadAppBranding(
  configDir = getConfigDir(),
  env: ManifestEnv = process.env
): AppBrandingConfig {
  return loadAppManifest(configDir, env).app;
}

/**
 * Returns public application branding cached by file mtime for automatic YAML reloads.
 */
export function getAppBranding(): AppBrandingConfig {
  const configDir = getConfigDir();
  const filePath = resolveYamlFile(configDir, 'app');
  const mtimeMs = filePath ? fs.statSync(filePath).mtimeMs : -1;

  if (
    cachedBranding &&
    cachedBranding.configDir === configDir &&
    cachedBranding.filePath === filePath &&
    cachedBranding.mtimeMs === mtimeMs
  ) {
    return cachedBranding.value;
  }

  const value = loadAppBranding(configDir, process.env);
  cachedBranding = { configDir, filePath, mtimeMs, value };
  return value;
}
