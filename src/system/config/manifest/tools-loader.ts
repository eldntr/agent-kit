import fs from 'node:fs';
import path from 'node:path';
import {
  type CachedManifest,
  getConfigDir,
  isPlainObject,
  type ManifestEnv,
  optionalNonEmptyString,
  parseYamlFile,
  readYamlBool,
  readYamlInt,
  resolveYamlFile,
} from './yaml-utils';

export type ToolParamType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
export type DeclarativeHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface BuiltInToolParamOverride {
  readonly type?: ToolParamType;
  readonly description?: string;
  readonly required?: boolean;
  readonly enum?: ReadonlyArray<string>;
  readonly default?: string | number | boolean;
}

export interface DeclarativeHttpToolSpec {
  readonly service?: string;
  readonly url?: string;
  readonly method: DeclarativeHttpMethod;
  readonly path?: string;
  readonly query_params?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly timeout_ms?: number;
  readonly response_path?: string;
  readonly limit_param?: string;
  readonly pick_fields?: Readonly<Record<string, string>>;
}

export interface BuiltInToolOverride {
  readonly enabled?: boolean;
  readonly requires_approval?: boolean;
  readonly domain?: string;
  readonly description?: string;
  readonly parameters?: Readonly<Record<string, BuiltInToolParamOverride>>;
  readonly http?: DeclarativeHttpToolSpec;
}

export type BuiltInToolsConfig = Readonly<Record<string, BuiltInToolOverride>>;

const VALID_PARAM_TYPES = new Set<ToolParamType>([
  'string',
  'number',
  'integer',
  'boolean',
  'array',
  'object',
]);

const VALID_HTTP_METHODS = new Set<DeclarativeHttpMethod>([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

interface CachedToolsSnapshot {
  configDir: string;
  signature: string;
  value: BuiltInToolsConfig;
}

let cachedTools: CachedToolsSnapshot | null = null;

export function clearToolsManifestCache(): void {
  cachedTools = null;
}

function parseStringRecord(raw: unknown): Record<string, string> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = k.trim();
    if (!cleanKey || v === undefined || v === null) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[cleanKey] = String(v);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseHttpToolSpec(raw: unknown): DeclarativeHttpToolSpec | undefined {
  if (!isPlainObject(raw)) return undefined;

  const service = optionalNonEmptyString(raw.service);
  const url = optionalNonEmptyString(raw.url)?.replace(/\/+$/, '');
  if (!service && !url) return undefined;

  const rawMethod = optionalNonEmptyString(raw.method)?.toUpperCase() as
    | DeclarativeHttpMethod
    | undefined;
  const method: DeclarativeHttpMethod =
    rawMethod && VALID_HTTP_METHODS.has(rawMethod) ? rawMethod : 'GET';

  const endpointPath = optionalNonEmptyString(raw.path);
  const queryParams = parseStringRecord(raw.query_params);
  const headers = parseStringRecord(raw.headers);
  const responsePath = optionalNonEmptyString(raw.response_path);
  const limitParam = optionalNonEmptyString(raw.limit_param);
  const pickFields = parseStringRecord(raw.pick_fields);
  const timeoutMs =
    raw.timeout_ms !== undefined
      ? Math.min(60_000, readYamlInt(raw.timeout_ms, 10_000, 500))
      : undefined;

  return {
    ...(service ? { service } : {}),
    ...(url ? { url } : {}),
    method,
    ...(endpointPath ? { path: endpointPath } : {}),
    ...(queryParams ? { query_params: queryParams } : {}),
    ...(headers ? { headers } : {}),
    ...(raw.body !== undefined ? { body: raw.body } : {}),
    ...(timeoutMs !== undefined ? { timeout_ms: timeoutMs } : {}),
    ...(responsePath ? { response_path: responsePath } : {}),
    ...(limitParam ? { limit_param: limitParam } : {}),
    ...(pickFields ? { pick_fields: pickFields } : {}),
  };
}

function parseToolsSection(
  section: Record<string, unknown>,
  target: Record<string, BuiltInToolOverride>
): void {
  for (const [toolName, rawEntry] of Object.entries(section)) {
    const cleanName = toolName.trim();
    if (!cleanName || !isPlainObject(rawEntry)) continue;

    const enabled =
      rawEntry.enabled !== undefined ? readYamlBool(rawEntry.enabled, true) : undefined;
    const requiresApproval =
      typeof rawEntry.requires_approval === 'boolean' ? rawEntry.requires_approval : undefined;
    const domain = optionalNonEmptyString(rawEntry.domain)?.toLowerCase();
    const description = optionalNonEmptyString(rawEntry.description);
    const http = parseHttpToolSpec(rawEntry.http);

    let parameters: Record<string, BuiltInToolParamOverride> | undefined;
    if (isPlainObject(rawEntry.parameters)) {
      const paramMap: Record<string, BuiltInToolParamOverride> = {};
      for (const [paramName, rawParam] of Object.entries(rawEntry.parameters)) {
        const cleanParam = paramName.trim();
        if (!cleanParam || !isPlainObject(rawParam)) continue;

        const rawType = optionalNonEmptyString(rawParam.type)?.toLowerCase() as
          | ToolParamType
          | undefined;
        const paramType = rawType && VALID_PARAM_TYPES.has(rawType) ? rawType : undefined;
        const paramDesc = optionalNonEmptyString(rawParam.description);
        const paramReq = typeof rawParam.required === 'boolean' ? rawParam.required : undefined;
        const paramEnum = Array.isArray(rawParam.enum)
          ? rawParam.enum.map((v) => String(v).trim()).filter(Boolean)
          : undefined;
        const paramDefault =
          typeof rawParam.default === 'string' ||
          typeof rawParam.default === 'number' ||
          typeof rawParam.default === 'boolean'
            ? rawParam.default
            : undefined;

        if (
          paramType ||
          paramDesc ||
          paramReq !== undefined ||
          (paramEnum && paramEnum.length > 0) ||
          paramDefault !== undefined
        ) {
          paramMap[cleanParam] = {
            ...(paramType ? { type: paramType } : {}),
            ...(paramDesc ? { description: paramDesc } : {}),
            ...(paramReq !== undefined ? { required: paramReq } : {}),
            ...(paramEnum && paramEnum.length > 0 ? { enum: paramEnum } : {}),
            ...(paramDefault !== undefined ? { default: paramDefault } : {}),
          };
        }
      }
      if (Object.keys(paramMap).length > 0) {
        parameters = paramMap;
      }
    }

    target[cleanName] = {
      ...(enabled !== undefined ? { enabled } : {}),
      ...(requiresApproval !== undefined ? { requires_approval: requiresApproval } : {}),
      ...(domain !== undefined ? { domain } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(parameters !== undefined ? { parameters } : {}),
      ...(http !== undefined ? { http } : {}),
    };
  }
}

function collectToolManifestFiles(configDir: string): string[] {
  const files: string[] = [];
  const mainFile = resolveYamlFile(configDir, 'tools');
  if (mainFile) {
    files.push(mainFile);
  }

  const toolsSubDir = path.join(configDir, 'tools');
  if (fs.existsSync(toolsSubDir) && fs.statSync(toolsSubDir).isDirectory()) {
    const subEntries = fs
      .readdirSync(toolsSubDir)
      .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
      .sort();
    for (const entry of subEntries) {
      const fullPath = path.join(toolsSubDir, entry);
      if (fs.statSync(fullPath).isFile()) {
        files.push(fullPath);
      }
    }
  }

  return files;
}

/**
 * Loads built-in tool enablement, approval gates, prompt copy overrides, and declarative
 * HTTP tool specs from `config/tools.yaml` plus any `config/tools/*.yaml` drop-in files.
 */
export function loadBuiltInToolsConfig(
  configDir = getConfigDir(),
  env: ManifestEnv = process.env
): BuiltInToolsConfig {
  const files = collectToolManifestFiles(configDir);
  if (files.length === 0) {
    return {};
  }

  const result: Record<string, BuiltInToolOverride> = {};
  for (const filePath of files) {
    const parsed = parseYamlFile(filePath, env);
    if (!parsed) continue;
    const section = isPlainObject(parsed.tools) ? parsed.tools : parsed;
    parseToolsSection(section, result);
  }

  return result;
}

/**
 * Returns built-in tool overrides and declarative YAML tools cached by combined file mtime
 * so edits or new `config/tools/*.yaml` drop-ins reload automatically without code changes.
 */
export function getBuiltInToolsConfig(): BuiltInToolsConfig {
  const configDir = getConfigDir();
  const files = collectToolManifestFiles(configDir);
  const signature = files
    .map((filePath) => `${filePath}:${fs.statSync(filePath).mtimeMs}`)
    .join('|');

  if (cachedTools && cachedTools.configDir === configDir && cachedTools.signature === signature) {
    return cachedTools.value;
  }

  const value = loadBuiltInToolsConfig(configDir, process.env);
  cachedTools = { configDir, signature, value };
  return value;
}

/**
 * Applies YAML enablement, domain/approval metadata, and copy overrides onto base tool
 * definitions immutably.
 */
export function applyToolOverrides<
  T extends {
    name: string;
    description: string;
    parameters: Record<string, any>;
    domain?: string;
    requiresApproval?: boolean;
  },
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

      for (const [paramName, paramOverride] of Object.entries(override.parameters)) {
        if (
          paramOverride.description &&
          Object.hasOwn(origProps, paramName) &&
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
      ...(override.domain !== undefined ? { domain: override.domain } : {}),
      ...(override.requires_approval !== undefined
        ? { requiresApproval: override.requires_approval }
        : {}),
    });
  }

  return out;
}

export type { CachedManifest };
