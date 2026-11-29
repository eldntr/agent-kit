import fs from 'fs';
import path from 'path';

export type SeedMcpTransport = 'sse' | 'streamable_http' | 'http';
export type SeedAutomationOutputMode = 'json' | 'text' | 'full';
export type SeedModelProvider = 'openrouter';
export type SeedEnv = Record<string, string | undefined>;

export interface NormalizedMcpServerSeed {
  id?: string;
  user_id?: string;
  name: string;
  label: string;
  url: string;
  transport: SeedMcpTransport;
  category: string;
  description: string;
  headers?: Record<string, string>;
  is_public: boolean;
  is_system: boolean;
  is_active: boolean;
}

export interface NormalizedAutomationSeed {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string;
  system_prompt?: string;
  custom_rules?: string;
  allowed_tools: string[];
  active_skills: string[];
  model?: string;
  fallback_models?: string[];
  temperature: number;
  output_mode: SeedAutomationOutputMode;
  require_approval: boolean;
  schedule_cron?: string;
  schedule_prompt?: string;
  plugins?: string[];
  is_active: boolean;
}

export interface NormalizedModelSeed {
  id?: string;
  user_id?: string;
  model_id: string;
  label: string;
  provider: SeedModelProvider;
  description: string;
  is_default: boolean;
  is_system: boolean;
  is_active: boolean;
}

export interface NormalizedServiceSeed {
  id?: string;
  name: string;
  label: string;
  url: string;
  timeout_ms: number;
  default_limit?: number;
  description: string;
  is_system: boolean;
  is_active: boolean;
}

const VALID_TRANSPORTS = new Set<SeedMcpTransport>([
  'sse',
  'streamable_http',
  'http',
]);
const VALID_OUTPUT_MODES = new Set<SeedAutomationOutputMode>([
  'json',
  'text',
  'full',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

function normalizeHeaders(value: unknown): Record<string, string> | undefined {
  if (!isPlainObject(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, rawVal] of Object.entries(value)) {
    const cleanKey = key.trim();
    const cleanVal = optionalTrimmedString(rawVal);
    if (cleanKey && cleanVal) {
      result[cleanKey] = cleanVal;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Expands `${VAR}` and `${VAR:-fallback}` placeholders inside strings, arrays, and plain objects.
 */
export function resolveEnvTemplates<T>(
  value: T,
  env: SeedEnv = process.env
): T {
  if (typeof value === 'string') {
    const resolved = value.replace(
      /\$\{([A-Z0-9_]+)(?::-([^}]*))?\}/g,
      (_match, varName: string, fallback: string | undefined) => {
        const envVal = env[varName];
        return envVal !== undefined && envVal !== '' ? envVal : (fallback ?? '');
      }
    );
    return resolved as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveEnvTemplates(item, env)) as T;
  }

  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = resolveEnvTemplates(val, env);
    }
    return out as T;
  }

  return value;
}

/**
 * Resolves the root directory containing JSON seed manifests (`seeds/` by default).
 */
export function getSeedsDir(
  cwd = process.cwd(),
  env: SeedEnv = process.env
): string {
  const configured = optionalTrimmedString(env.SEEDS_DIR);
  if (configured) {
    return path.isAbsolute(configured)
      ? path.normalize(configured)
      : path.resolve(cwd, configured);
  }
  return path.join(cwd, 'seeds');
}

/**
 * Loads raw entries from `<seedsDir>/<resourceName>.json` and sorted `<seedsDir>/<resourceName>/*.json`.
 */
export function loadJsonSeedEntries(
  seedsDir: string,
  resourceName: string,
  env: SeedEnv = process.env
): unknown[] {
  const candidateFiles: string[] = [];

  const rootFile = path.join(seedsDir, `${resourceName}.json`);
  if (fs.existsSync(rootFile) && fs.statSync(rootFile).isFile()) {
    candidateFiles.push(rootFile);
  }

  const modularDir = path.join(seedsDir, resourceName);
  if (fs.existsSync(modularDir) && fs.statSync(modularDir).isDirectory()) {
    const dirFiles = fs
      .readdirSync(modularDir)
      .filter((name) => name.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => path.join(modularDir, name))
      .filter((fullPath) => fs.statSync(fullPath).isFile());
    candidateFiles.push(...dirFiles);
  }

  const entries: unknown[] = [];
  for (const filePath of candidateFiles) {
    let parsed: unknown;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      parsed = JSON.parse(raw);
    } catch (err) {
      console.warn(`[Seed] Failed to parse JSON seed file ${filePath}:`, err);
      continue;
    }

    const items = Array.isArray(parsed)
      ? parsed
      : isPlainObject(parsed)
      ? [parsed]
      : null;

    if (!items) {
      console.warn(
        `[Seed] Skipping ${filePath}: top-level JSON must be an object or array.`
      );
      continue;
    }

    for (const item of items) {
      entries.push(resolveEnvTemplates(item, env));
    }
  }

  return entries;
}

/**
 * Loads, validates, and deduplicates MCP server seed definitions by `name`.
 */
export function loadMcpServerSeeds(
  seedsDir = getSeedsDir(),
  env: SeedEnv = process.env
): NormalizedMcpServerSeed[] {
  const rawEntries = loadJsonSeedEntries(seedsDir, 'mcp-servers', env);
  const byName = new Map<string, NormalizedMcpServerSeed>();

  for (const entry of rawEntries) {
    if (!isPlainObject(entry)) continue;

    const name = optionalTrimmedString(entry.name)?.toLowerCase();
    const url = optionalTrimmedString(entry.url);
    if (!name || !url) {
      console.warn(
        `[Seed] Skipping invalid MCP server seed (missing name or url): ${String(
          entry.name ?? 'unknown'
        )}`
      );
      continue;
    }

    const rawTransport = optionalTrimmedString(entry.transport)?.toLowerCase();
    const transport: SeedMcpTransport =
      rawTransport && VALID_TRANSPORTS.has(rawTransport as SeedMcpTransport)
        ? (rawTransport as SeedMcpTransport)
        : 'sse';

    const headers = normalizeHeaders(entry.headers);
    const id = optionalTrimmedString(entry.id);
    const userId = optionalTrimmedString(entry.user_id);

    const normalized: NormalizedMcpServerSeed = {
      ...(id ? { id } : {}),
      ...(userId ? { user_id: userId } : {}),
      name,
      label: optionalTrimmedString(entry.label) ?? name,
      url,
      transport,
      category: optionalTrimmedString(entry.category) ?? 'general',
      description:
        typeof entry.description === 'string' ? entry.description.trim() : '',
      ...(headers ? { headers } : {}),
      is_public: typeof entry.is_public === 'boolean' ? entry.is_public : true,
      is_system: typeof entry.is_system === 'boolean' ? entry.is_system : true,
      is_active: typeof entry.is_active === 'boolean' ? entry.is_active : true,
    };

    byName.set(name, normalized);
  }

  return [...byName.values()];
}

/**
 * Loads, validates, and deduplicates automation seed definitions by `user_id:slug`.
 */
export function loadAutomationSeeds(
  seedsDir = getSeedsDir(),
  env: SeedEnv = process.env
): NormalizedAutomationSeed[] {
  const rawEntries = loadJsonSeedEntries(seedsDir, 'automations', env);
  const byKey = new Map<string, NormalizedAutomationSeed>();

  for (const entry of rawEntries) {
    if (!isPlainObject(entry)) continue;

    const name = optionalTrimmedString(entry.name);
    if (!name) {
      console.warn('[Seed] Skipping automation seed without valid name.');
      continue;
    }

    const slugSource = optionalTrimmedString(entry.slug) ?? name;
    const slug = slugSource
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    if (!slug) {
      console.warn(
        `[Seed] Skipping automation seed '${name}' with invalid slug.`
      );
      continue;
    }

    const userId = optionalTrimmedString(entry.user_id) ?? 'default';
    const id =
      optionalTrimmedString(entry.id) ?? `auto_${slug.replace(/-/g, '_')}`;
    const systemPrompt = optionalTrimmedString(entry.system_prompt);
    const customRules = optionalTrimmedString(entry.custom_rules);
    const model = optionalTrimmedString(entry.model);
    const scheduleCron = optionalTrimmedString(entry.schedule_cron);
    const schedulePrompt = optionalTrimmedString(entry.schedule_prompt);
    const fallbackModels = normalizeStringArray(entry.fallback_models);
    const plugins = Array.isArray(entry.plugins)
      ? normalizeStringArray(entry.plugins)
      : undefined;

    const rawOutputMode = optionalTrimmedString(entry.output_mode)?.toLowerCase();
    const outputMode: SeedAutomationOutputMode =
      rawOutputMode &&
      VALID_OUTPUT_MODES.has(rawOutputMode as SeedAutomationOutputMode)
        ? (rawOutputMode as SeedAutomationOutputMode)
        : 'json';

    const temperature =
      typeof entry.temperature === 'number' && Number.isFinite(entry.temperature)
        ? entry.temperature
        : 0.3;

    const normalized: NormalizedAutomationSeed = {
      id,
      user_id: userId,
      name,
      slug,
      description:
        typeof entry.description === 'string' ? entry.description.trim() : '',
      ...(systemPrompt ? { system_prompt: systemPrompt } : {}),
      ...(customRules ? { custom_rules: customRules } : {}),
      allowed_tools: normalizeStringArray(entry.allowed_tools),
      active_skills: normalizeStringArray(entry.active_skills),
      ...(model ? { model } : {}),
      ...(fallbackModels.length > 0 ? { fallback_models: fallbackModels } : {}),
      temperature,
      output_mode: outputMode,
      require_approval:
        typeof entry.require_approval === 'boolean'
          ? entry.require_approval
          : false,
      ...(scheduleCron ? { schedule_cron: scheduleCron } : {}),
      ...(schedulePrompt ? { schedule_prompt: schedulePrompt } : {}),
      ...(plugins !== undefined ? { plugins } : {}),
      is_active: typeof entry.is_active === 'boolean' ? entry.is_active : true,
    };

    byKey.set(`${userId}:${slug}`, normalized);
  }

  return [...byKey.values()];
}

/**
 * Loads, validates, and deduplicates model catalog seed definitions by `model_id`.
 */
export function loadModelSeeds(
  seedsDir = getSeedsDir(),
  env: SeedEnv = process.env
): NormalizedModelSeed[] {
  const rawEntries = loadJsonSeedEntries(seedsDir, 'models', env);
  const byModelId = new Map<string, NormalizedModelSeed>();

  for (const entry of rawEntries) {
    if (!isPlainObject(entry)) continue;

    const modelId = optionalTrimmedString(entry.model_id);
    if (!modelId || /\s/.test(modelId)) {
      console.warn(
        `[Seed] Skipping invalid model seed (missing or whitespace model_id): ${String(
          entry.model_id ?? 'unknown'
        )}`
      );
      continue;
    }

    const id = optionalTrimmedString(entry.id);
    const userId = optionalTrimmedString(entry.user_id);

    const normalized: NormalizedModelSeed = {
      ...(id ? { id } : {}),
      ...(userId ? { user_id: userId } : {}),
      model_id: modelId,
      label: optionalTrimmedString(entry.label) ?? modelId,
      provider: 'openrouter',
      description:
        typeof entry.description === 'string' ? entry.description.trim() : '',
      is_default:
        typeof entry.is_default === 'boolean' ? entry.is_default : false,
      is_system: typeof entry.is_system === 'boolean' ? entry.is_system : true,
      is_active: typeof entry.is_active === 'boolean' ? entry.is_active : true,
    };

    byModelId.set(modelId, normalized);
  }

  return [...byModelId.values()];
}

/**
 * Loads, validates, and deduplicates external service seed definitions by `name`.
 */
export function loadServiceSeeds(
  seedsDir = getSeedsDir(),
  env: SeedEnv = process.env
): NormalizedServiceSeed[] {
  const rawEntries = loadJsonSeedEntries(seedsDir, 'services', env);
  const byName = new Map<string, NormalizedServiceSeed>();

  for (const entry of rawEntries) {
    if (!isPlainObject(entry)) continue;

    const name = optionalTrimmedString(entry.name)?.toLowerCase();
    const rawUrl = optionalTrimmedString(entry.url);
    const url = rawUrl ? rawUrl.replace(/\/+$/, '') : undefined;
    if (!name || !url) {
      console.warn(
        `[Seed] Skipping invalid service seed (missing name or url): ${String(
          entry.name ?? 'unknown'
        )}`
      );
      continue;
    }

    const timeoutMs =
      typeof entry.timeout_ms === 'number' &&
      Number.isFinite(entry.timeout_ms) &&
      entry.timeout_ms >= 500
        ? Math.trunc(entry.timeout_ms)
        : 5000;

    const defaultLimit =
      typeof entry.default_limit === 'number' &&
      Number.isFinite(entry.default_limit) &&
      entry.default_limit >= 1
        ? Math.trunc(entry.default_limit)
        : undefined;

    const id = optionalTrimmedString(entry.id);

    const normalized: NormalizedServiceSeed = {
      ...(id ? { id } : {}),
      name,
      label: optionalTrimmedString(entry.label) ?? name,
      url,
      timeout_ms: timeoutMs,
      ...(defaultLimit !== undefined ? { default_limit: defaultLimit } : {}),
      description:
        typeof entry.description === 'string' ? entry.description.trim() : '',
      is_system: typeof entry.is_system === 'boolean' ? entry.is_system : true,
      is_active: typeof entry.is_active === 'boolean' ? entry.is_active : true,
    };

    byName.set(name, normalized);
  }

  return [...byName.values()];
}
