import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import {
  DEFAULT_APP_BRANDING,
  normalizeStoragePrefix,
  type AppBrandingConfig,
} from '../../shared/app-config';
import { resolveEnvTemplates } from '../db/seed-loader';

export type ManifestEnv = Record<string, string | undefined>;
export type ManifestApprovalMode = 'off' | 'side_effects' | 'all';

export interface AppRuntimeDefaults {
  readonly llm: {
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
}

export interface AppManifest {
  readonly app: AppBrandingConfig;
  readonly defaults: AppRuntimeDefaults;
}

export const DEFAULT_APP_RUNTIME_DEFAULTS: AppRuntimeDefaults = {
  llm: {
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    fallbackModels: [
      'google/gemini-2.0-flash-001',
      'meta-llama/llama-3.3-70b-instruct',
    ],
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
};

export interface BuiltInToolParamOverride {
  readonly description?: string;
}

export interface BuiltInToolOverride {
  readonly enabled?: boolean;
  readonly requires_approval?: boolean;
  readonly description?: string;
  readonly parameters?: Readonly<Record<string, BuiltInToolParamOverride>>;
}

export type BuiltInToolsConfig = Readonly<Record<string, BuiltInToolOverride>>;

interface CachedManifest<T> {
  configDir: string;
  filePath: string | null;
  mtimeMs: number;
  value: T;
}

let cachedBranding: CachedManifest<AppBrandingConfig> | null = null;
let cachedTools: CachedManifest<BuiltInToolsConfig> | null = null;
const warnedMessages = new Set<string>();

function warnOnce(key: string, message: string, err?: unknown): void {
  if (warnedMessages.has(key)) return;
  warnedMessages.add(key);
  if (err !== undefined) {
    console.warn(message, err);
  } else {
    console.warn(message);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readYamlText(value: unknown, fallback: string): string {
  return optionalNonEmptyString(value) ?? fallback;
}

function readYamlUrl(value: unknown, fallback: string): string {
  const cleaned = optionalNonEmptyString(value);
  return cleaned ? cleaned.replace(/\/+$/, '') : fallback;
}

function readYamlStringArray(
  value: unknown,
  fallback: ReadonlyArray<string>
): string[] {
  if (!Array.isArray(value)) return [...fallback];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

function readYamlBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes') return true;
    if (clean === 'false' || clean === '0' || clean === 'no') return false;
  }
  return fallback;
}

function readYamlInt(value: unknown, fallback: number, min = 1): number {
  let parsed: number;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) return fallback;
    parsed = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return fallback;
    parsed = Number.parseInt(trimmed, 10);
  } else {
    return fallback;
  }
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function readYamlFloat(
  value: unknown,
  fallback: number,
  min = 0,
  max?: number
): number {
  let parsed: number;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string' && value.trim()) {
    parsed = Number(value.trim());
  } else {
    return fallback;
  }
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  if (max !== undefined && parsed > max) return fallback;
  return parsed;
}

function resolveYamlFile(configDir: string, baseName: string): string | null {
  for (const ext of ['.yaml', '.yml']) {
    const candidate = path.join(configDir, `${baseName}${ext}`);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function parseYamlFile(
  filePath: string,
  env: ManifestEnv
): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = yaml.load(raw);
    if (!isPlainObject(parsed)) {
      warnOnce(
        `shape:${filePath}`,
        `[Config] Ignoring ${filePath}: top-level YAML must be a mapping object.`
      );
      return null;
    }
    const resolved = resolveEnvTemplates(parsed, env);
    return isPlainObject(resolved) ? resolved : null;
  } catch (err) {
    warnOnce(
      `parse:${filePath}`,
      `[Config] Failed to parse YAML manifest ${filePath}:`,
      err
    );
    return null;
  }
}

/**
 * Clears cached YAML manifest state (intended for tests).
 */
export function clearAppManifestCache(): void {
  cachedBranding = null;
  cachedTools = null;
  warnedMessages.clear();
}

/**
 * Resolves the config manifest directory (`<cwd>/config` by default, or `CONFIG_DIR`).
 */
export function getConfigDir(
  cwd = process.cwd(),
  env: ManifestEnv = process.env
): string {
  const configured = optionalNonEmptyString(env.CONFIG_DIR);
  if (configured) {
    return path.isAbsolute(configured)
      ? path.normalize(configured)
      : path.resolve(cwd, configured);
  }
  return path.join(cwd, 'config');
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
    description: readYamlText(
      appSection.description,
      DEFAULT_APP_BRANDING.description
    ),
    openrouterTitle: readYamlText(
      appSection.openrouter_title,
      DEFAULT_APP_BRANDING.openrouterTitle
    ),
    mcpClientName: readYamlText(
      appSection.mcp_client_name,
      DEFAULT_APP_BRANDING.mcpClientName
    ),
    serviceName: readYamlText(
      appSection.service_name,
      DEFAULT_APP_BRANDING.serviceName
    ),
    sandboxLabel: readYamlText(
      appSection.sandbox_label,
      DEFAULT_APP_BRANDING.sandboxLabel
    ),
    chartAlt: readYamlText(appSection.chart_alt, DEFAULT_APP_BRANDING.chartAlt),
    storagePrefix: rawPrefix
      ? normalizeStoragePrefix(rawPrefix)
      : DEFAULT_APP_BRANDING.storagePrefix,
  };

  const llmSec = isPlainObject(parsed.llm) ? parsed.llm : {};
  const sandboxSec = isPlainObject(parsed.sandbox) ? parsed.sandbox : {};
  const mcpSec = isPlainObject(parsed.mcp) ? parsed.mcp : {};
  const agentSec = isPlainObject(parsed.agent) ? parsed.agent : {};
  const schedulerSec = isPlainObject(parsed.scheduler) ? parsed.scheduler : {};
  const compactorSec = isPlainObject(parsed.compactor) ? parsed.compactor : {};

  const rawDefaultRuntime = optionalNonEmptyString(
    sandboxSec.default_runtime
  )?.toLowerCase();
  const sandboxDefaultRuntime: 'bash' | 'python' =
    rawDefaultRuntime === 'python'
      ? 'python'
      : rawDefaultRuntime === 'bash'
      ? 'bash'
      : DEFAULT_APP_RUNTIME_DEFAULTS.sandbox.defaultRuntime;

  const rawApproval = optionalNonEmptyString(
    agentSec.default_approval_mode
  )?.toLowerCase();
  const defaultApprovalMode: ManifestApprovalMode =
    rawApproval === 'off' || rawApproval === 'all' || rawApproval === 'side_effects'
      ? rawApproval
      : DEFAULT_APP_RUNTIME_DEFAULTS.agent.defaultApprovalMode;

  const d = DEFAULT_APP_RUNTIME_DEFAULTS;
  const defaults: AppRuntimeDefaults = {
    llm: {
      baseUrl: readYamlUrl(llmSec.base_url, d.llm.baseUrl),
      defaultModel: readYamlText(llmSec.default_model, d.llm.defaultModel),
      fallbackModels: readYamlStringArray(
        llmSec.fallback_models,
        d.llm.fallbackModels
      ),
      verifyTimeoutMs: readYamlInt(
        llmSec.verify_timeout_ms,
        d.llm.verifyTimeoutMs,
        1000
      ),
      maxModelIdLength: readYamlInt(
        llmSec.max_model_id_length,
        d.llm.maxModelIdLength,
        16
      ),
      maxRetries: readYamlInt(llmSec.max_retries, d.llm.maxRetries, 0),
      retryBaseDelayMs: readYamlInt(
        llmSec.retry_base_delay_ms,
        d.llm.retryBaseDelayMs,
        100
      ),
    },
    sandbox: {
      defaultRuntime: sandboxDefaultRuntime,
      timeoutMs: readYamlInt(sandboxSec.timeout_ms, d.sandbox.timeoutMs, 1000),
    },
    mcp: {
      clientVersion: readYamlText(mcpSec.client_version, d.mcp.clientVersion),
      cacheTtlMs: readYamlInt(mcpSec.cache_ttl_ms, d.mcp.cacheTtlMs, 0),
      connectTimeoutMs: readYamlInt(
        mcpSec.connect_timeout_ms,
        d.mcp.connectTimeoutMs,
        500
      ),
      verifyTimeoutMs: readYamlInt(
        mcpSec.verify_timeout_ms,
        d.mcp.verifyTimeoutMs,
        500
      ),
    },
    agent: {
      maxContextMessages: readYamlInt(
        agentSec.max_context_messages,
        d.agent.maxContextMessages,
        1
      ),
      maxContextTokens: readYamlInt(
        agentSec.max_context_tokens,
        d.agent.maxContextTokens,
        1000
      ),
      compactKeepRecent: readYamlInt(
        agentSec.compact_keep_recent,
        d.agent.compactKeepRecent,
        2
      ),
      maxIterations: readYamlInt(
        agentSec.max_iterations,
        d.agent.maxIterations,
        1
      ),
      defaultTemperature: readYamlFloat(
        agentSec.default_temperature,
        d.agent.defaultTemperature,
        0,
        1.5
      ),
      defaultApprovalMode,
    },
    scheduler: {
      enabled: readYamlBool(schedulerSec.enabled, d.scheduler.enabled),
      tickIntervalMs: readYamlInt(
        schedulerSec.tick_interval_ms,
        d.scheduler.tickIntervalMs,
        5000
      ),
    },
    compactor: {
      maxArrayItems: readYamlInt(
        compactorSec.max_array_items,
        d.compactor.maxArrayItems,
        1
      ),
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

/**
 * Loads built-in tool enablement, approval gates, and prompt copy overrides from `config/tools.yaml`.
 */
export function loadBuiltInToolsConfig(
  configDir = getConfigDir(),
  env: ManifestEnv = process.env
): BuiltInToolsConfig {
  const filePath = resolveYamlFile(configDir, 'tools');
  if (!filePath) {
    return {};
  }

  const parsed = parseYamlFile(filePath, env);
  if (!parsed) {
    return {};
  }

  const section = isPlainObject(parsed.tools) ? parsed.tools : parsed;
  const result: Record<string, BuiltInToolOverride> = {};

  for (const [toolName, rawEntry] of Object.entries(section)) {
    const cleanName = toolName.trim();
    if (!cleanName || !isPlainObject(rawEntry)) continue;

    const enabled =
      typeof rawEntry.enabled === 'boolean' ? rawEntry.enabled : undefined;
    const requiresApproval =
      typeof rawEntry.requires_approval === 'boolean'
        ? rawEntry.requires_approval
        : undefined;
    const description = optionalNonEmptyString(rawEntry.description);

    let parameters: Record<string, BuiltInToolParamOverride> | undefined;
    if (isPlainObject(rawEntry.parameters)) {
      const paramMap: Record<string, BuiltInToolParamOverride> = {};
      for (const [paramName, rawParam] of Object.entries(rawEntry.parameters)) {
        const cleanParam = paramName.trim();
        if (!cleanParam || !isPlainObject(rawParam)) continue;
        const paramDesc = optionalNonEmptyString(rawParam.description);
        if (paramDesc) {
          paramMap[cleanParam] = { description: paramDesc };
        }
      }
      if (Object.keys(paramMap).length > 0) {
        parameters = paramMap;
      }
    }

    result[cleanName] = {
      ...(enabled !== undefined ? { enabled } : {}),
      ...(requiresApproval !== undefined
        ? { requires_approval: requiresApproval }
        : {}),
      ...(description !== undefined ? { description } : {}),
      ...(parameters !== undefined ? { parameters } : {}),
    };
  }

  return result;
}

/**
 * Returns built-in tool overrides cached by file mtime for automatic YAML reloads.
 */
export function getBuiltInToolsConfig(): BuiltInToolsConfig {
  const configDir = getConfigDir();
  const filePath = resolveYamlFile(configDir, 'tools');
  const mtimeMs = filePath ? fs.statSync(filePath).mtimeMs : -1;

  if (
    cachedTools &&
    cachedTools.configDir === configDir &&
    cachedTools.filePath === filePath &&
    cachedTools.mtimeMs === mtimeMs
  ) {
    return cachedTools.value;
  }

  const value = loadBuiltInToolsConfig(configDir, process.env);
  cachedTools = { configDir, filePath, mtimeMs, value };
  return value;
}

/**
 * Applies YAML enablement and copy overrides onto base built-in tool definitions immutably.
 */
export function applyToolOverrides<
  T extends { name: string; description: string; parameters: Record<string, any> },
>(tools: readonly T[], overrides: BuiltInToolsConfig): T[] {
  const out: T[] = [];

  for (const tool of tools) {
    const override = overrides[tool.name];
    if (override?.enabled === false) {
      continue;
    }
    if (!override) {
      out.push(tool);
      continue;
    }

    let nextParameters = tool.parameters;
    if (
      override.parameters &&
      isPlainObject(tool.parameters) &&
      isPlainObject(tool.parameters.properties)
    ) {
      const origProps = tool.parameters.properties as Record<string, unknown>;
      let propsChanged = false;
      const nextProps: Record<string, unknown> = { ...origProps };

      for (const [paramName, paramOverride] of Object.entries(
        override.parameters
      )) {
        if (
          paramOverride.description &&
          Object.prototype.hasOwnProperty.call(origProps, paramName) &&
          isPlainObject(origProps[paramName])
        ) {
          nextProps[paramName] = {
            ...origProps[paramName],
            description: paramOverride.description,
          };
          propsChanged = true;
        }
      }

      if (propsChanged) {
        nextParameters = {
          ...tool.parameters,
          properties: nextProps,
        };
      }
    }

    out.push({
      ...tool,
      description: override.description ?? tool.description,
      parameters: nextParameters,
    });
  }

  return out;
}
