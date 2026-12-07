import 'server-only';
import crypto from 'crypto';
import type { ApprovalPolicyConfig } from '../../shared';
import type { AppBrandingConfig } from '../../shared/app-config';
import {
  getConfigDir,
  loadAppManifest,
  type ManifestApprovalMode,
  type ManifestLlmProvider,
} from './app-manifest';

export type EnvMap = Record<string, string | undefined>;
export type SandboxDefaultRuntime = 'bash' | 'python';

export interface GraderConfig {
  readonly app: AppBrandingConfig;
  readonly auth: {
    readonly sessionSecret: string;
    readonly requireLogin: boolean;
    readonly sessionTtlSeconds: number;
  };
  readonly llm: {
    readonly provider: ManifestLlmProvider;
    readonly openaiApiKey: string;
    readonly openrouterApiKey: string;
    readonly openrouterBaseUrl: string;
    readonly openrouterModel: string;
    readonly fallbackModels: ReadonlyArray<string>;
    readonly openrouterReferer: string;
    readonly openrouterTitle: string;
    readonly verifyTimeoutMs: number;
    readonly maxModelIdLength: number;
    readonly maxRetries: number;
    readonly retryBaseDelayMs: number;
  };
  readonly db: {
    readonly mongoUri: string;
    readonly databaseName: string;
    readonly maxPoolSize: number;
    readonly minPoolSize: number;
    readonly maxIdleTimeMs: number;
    readonly serverSelectionTimeoutMs: number;
    readonly connectTimeoutMs: number;
  };
  readonly sandbox: {
    readonly defaultRuntime: SandboxDefaultRuntime;
    readonly timeoutMs: number;
    readonly apiToken: string;
  };
  readonly mcp: {
    readonly clientName: string;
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
    readonly maxConcurrentRuns: number;
    readonly runTimeoutMs: number;
  };
  readonly compactor: {
    readonly maxArrayItems: number;
    readonly maxStringFieldLen: number;
    readonly maxToolOutputChars: number;
  };
  readonly approval: ApprovalPolicyConfig;
  readonly redis: {
    readonly url: string;
    readonly keyPrefix: string;
  };
  readonly security: {
    readonly encryptionKey: string;
    readonly trustedProxyHops: number;
    readonly allowPrivateOutboundUrls: boolean;
    readonly adminUsers: ReadonlyArray<string>;
  };
  readonly observability: {
    readonly langsmithTracing: boolean;
    readonly langsmithApiKey: string;
    readonly langsmithProject: string;
    readonly langsmithEndpoint: string;
  };
}

function readString(env: EnvMap, key: string, fallback: string): string {
  const raw = env[key];
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : fallback;
}

function readUrl(env: EnvMap, key: string, fallback: string): string {
  return readString(env, key, fallback).replace(/\/+$/, '');
}

function readBool(env: EnvMap, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim().toLowerCase();
  if (clean === 'true' || clean === '1' || clean === 'yes') return true;
  if (clean === 'false' || clean === '0' || clean === 'no') return false;
  return fallback;
}

function readInt(env: EnvMap, key: string, fallback: number, min = 1): number {
  const raw = env[key];
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}

function readFloat(env: EnvMap, key: string, fallback: number, min = 0, max?: number): number {
  const raw = env[key];
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  if (max !== undefined && parsed > max) return fallback;
  return parsed;
}

export type AppConfig = GraderConfig;

declare global {
  // eslint-disable-next-line no-var
  var _agentKitEphemeralAuthSecret: string | undefined;
}

function getOrGenerateDevAuthSecret(): string {
  if (!global._agentKitEphemeralAuthSecret) {
    global._agentKitEphemeralAuthSecret = crypto.randomBytes(32).toString('hex');
  }
  return global._agentKitEphemeralAuthSecret;
}

/**
 * Loads typed runtime configuration from environment secrets/URLs and `config/app.yaml` defaults.
 */
export function loadConfig(env: EnvMap = process.env): GraderConfig {
  const { app, defaults } = loadAppManifest(getConfigDir(process.cwd(), env), env);
  const rawDefaultRuntime = readString(
    env,
    'SANDBOX_DEFAULT_RUNTIME',
    defaults.sandbox.defaultRuntime
  ).toLowerCase();
  const sandboxDefaultRuntime: SandboxDefaultRuntime =
    rawDefaultRuntime === 'python' ? 'python' : 'bash';

  const mongoUri = readString(env, 'MONGODB_URI', 'mongodb://127.0.0.1:27017');
  const databaseName = readString(env, 'MONGODB_DB', 'decision_agent');

  const explicitAuthSecret = readString(env, 'AUTH_SECRET', '');
  const isProdRuntime =
    env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build';
  if (isProdRuntime && explicitAuthSecret.length < 32) {
    throw new Error(
      'AUTH_SECRET must be set to a random string of at least 32 characters in production.'
    );
  }
  const sessionSecret = explicitAuthSecret || getOrGenerateDevAuthSecret();

  const fallbackModelsRaw = readString(env, 'LLM_FALLBACK_MODELS', '');
  const fallbackModels = fallbackModelsRaw
    ? fallbackModelsRaw
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    : [...defaults.llm.fallbackModels];

  const adminUsersRaw = readString(env, 'ADMIN_USERS', '');
  const adminUsers = adminUsersRaw
    ? adminUsersRaw
        .split(',')
        .map((u) => u.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const maxAgentTemperature = readFloat(
    env,
    'MAX_TEMPERATURE',
    defaults.agent.maxTemperature,
    0,
    2
  );

  return {
    app,
    auth: {
      sessionSecret,
      requireLogin: readBool(env, 'AUTH_REQUIRE_LOGIN', false),
      sessionTtlSeconds: readInt(env, 'AUTH_SESSION_TTL_SECONDS', 7 * 24 * 60 * 60, 300),
    },
    llm: {
      provider: (() => {
        const raw = readString(env, 'LLM_PROVIDER', defaults.llm.provider).toLowerCase();
        return raw === 'openai' || raw === 'anthropic' || raw === 'google' || raw === 'openrouter'
          ? raw
          : defaults.llm.provider;
      })(),
      openaiApiKey: readString(env, 'OPENAI_API_KEY', ''),
      openrouterApiKey: readString(env, 'OPENROUTER_API_KEY', ''),
      openrouterBaseUrl: readUrl(env, 'OPENROUTER_BASE_URL', defaults.llm.baseUrl),
      openrouterModel: readString(env, 'OPENROUTER_MODEL', defaults.llm.defaultModel),
      fallbackModels,
      openrouterReferer: readUrl(env, 'OPENROUTER_REFERER', app.url),
      openrouterTitle: readString(env, 'OPENROUTER_TITLE', app.openrouterTitle),
      verifyTimeoutMs: readInt(env, 'MODEL_VERIFY_TIMEOUT_MS', defaults.llm.verifyTimeoutMs, 1000),
      maxModelIdLength: readInt(env, 'MAX_MODEL_ID_LENGTH', defaults.llm.maxModelIdLength, 16),
      maxRetries: readInt(env, 'LLM_MAX_RETRIES', defaults.llm.maxRetries, 0),
      retryBaseDelayMs: readInt(env, 'LLM_RETRY_BASE_DELAY_MS', defaults.llm.retryBaseDelayMs, 100),
    },
    db: {
      mongoUri,
      databaseName,
      maxPoolSize: readInt(env, 'MONGODB_MAX_POOL_SIZE', 20, 1),
      minPoolSize: readInt(env, 'MONGODB_MIN_POOL_SIZE', 1, 0),
      maxIdleTimeMs: readInt(env, 'MONGODB_MAX_IDLE_TIME_MS', 30000, 1000),
      serverSelectionTimeoutMs: readInt(env, 'MONGODB_SERVER_SELECTION_TIMEOUT_MS', 3000, 500),
      connectTimeoutMs: readInt(env, 'MONGODB_CONNECT_TIMEOUT_MS', 3000, 500),
    },
    sandbox: {
      defaultRuntime: sandboxDefaultRuntime,
      timeoutMs: readInt(env, 'SANDBOX_TIMEOUT_MS', defaults.sandbox.timeoutMs, 1000),
      apiToken: readString(env, 'SANDBOX_API_TOKEN', ''),
    },
    mcp: {
      clientName: readString(env, 'MCP_CLIENT_NAME', app.mcpClientName),
      clientVersion: readString(env, 'MCP_CLIENT_VERSION', defaults.mcp.clientVersion),
      cacheTtlMs: readInt(env, 'MCP_CACHE_TTL_MS', defaults.mcp.cacheTtlMs, 0),
      connectTimeoutMs: readInt(env, 'MCP_CONNECT_TIMEOUT_MS', defaults.mcp.connectTimeoutMs, 500),
      verifyTimeoutMs: readInt(env, 'MCP_VERIFY_TIMEOUT_MS', defaults.mcp.verifyTimeoutMs, 500),
    },
    agent: {
      maxContextMessages: readInt(
        env,
        'MAX_CONTEXT_MESSAGES',
        defaults.agent.maxContextMessages,
        1
      ),
      maxContextTokens: readInt(env, 'MAX_CONTEXT_TOKENS', defaults.agent.maxContextTokens, 1000),
      compactKeepRecent: readInt(env, 'COMPACT_KEEP_RECENT', defaults.agent.compactKeepRecent, 2),
      maxIterations: readInt(env, 'MAX_AGENT_ITERATIONS', defaults.agent.maxIterations, 1),
      subagentMaxIterations: readInt(
        env,
        'SUBAGENT_MAX_ITERATIONS',
        defaults.agent.subagentMaxIterations,
        1
      ),
      subagentMaxDepth: readInt(env, 'SUBAGENT_MAX_DEPTH', defaults.agent.subagentMaxDepth, 0),
      maxTemperature: maxAgentTemperature,
      defaultTemperature: readFloat(
        env,
        'DEFAULT_TEMPERATURE',
        defaults.agent.defaultTemperature,
        0,
        maxAgentTemperature
      ),
      defaultApprovalMode: defaults.agent.defaultApprovalMode,
    },
    scheduler: {
      enabled: readBool(env, 'ENABLE_SCHEDULER', defaults.scheduler.enabled),
      tickIntervalMs: readInt(
        env,
        'SCHEDULER_TICK_INTERVAL_MS',
        defaults.scheduler.tickIntervalMs,
        5000
      ),
      maxConcurrentRuns: readInt(env, 'SCHEDULER_MAX_CONCURRENT_RUNS', 5, 1),
      runTimeoutMs: readInt(env, 'SCHEDULER_RUN_TIMEOUT_MS', 180_000, 5000),
    },
    compactor: {
      maxArrayItems: readInt(env, 'COMPACTOR_MAX_ARRAY_ITEMS', defaults.compactor.maxArrayItems, 1),
      maxStringFieldLen: readInt(
        env,
        'COMPACTOR_MAX_STRING_LEN',
        defaults.compactor.maxStringFieldLen,
        100
      ),
      maxToolOutputChars: readInt(
        env,
        'MAX_TOOL_OUTPUT_CHARS',
        defaults.compactor.maxToolOutputChars,
        500
      ),
    },
    approval: defaults.approval,
    redis: {
      url: readString(env, 'REDIS_URL', ''),
      keyPrefix: readString(env, 'REDIS_KEY_PREFIX', 'agent_kit:'),
    },
    security: {
      encryptionKey: readString(env, 'ENCRYPTION_KEY', ''),
      trustedProxyHops: readInt(env, 'TRUSTED_PROXY_HOPS', 0, 0),
      allowPrivateOutboundUrls: readBool(env, 'ALLOW_PRIVATE_OUTBOUND_URLS', false),
      adminUsers,
    },
    observability: {
      langsmithTracing: readBool(env, 'LANGSMITH_TRACING', defaults.observability.langsmithTracing),
      langsmithApiKey: readString(env, 'LANGSMITH_API_KEY', ''),
      langsmithProject: readString(
        env,
        'LANGSMITH_PROJECT',
        defaults.observability.langsmithProject
      ),
      langsmithEndpoint: readUrl(
        env,
        'LANGSMITH_ENDPOINT',
        defaults.observability.langsmithEndpoint
      ),
    },
  };
}

export const appConfig: GraderConfig = loadConfig();
