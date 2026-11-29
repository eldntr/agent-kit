import fs from 'node:fs';
import {
  type CachedManifest,
  getConfigDir,
  isPlainObject,
  type ManifestEnv,
  optionalNonEmptyString,
  parseYamlFile,
  resolveYamlFile,
} from './yaml-utils';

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

let cachedTools: CachedManifest<BuiltInToolsConfig> | null = null;

export function clearToolsManifestCache(): void {
  cachedTools = null;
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

    const enabled = typeof rawEntry.enabled === 'boolean' ? rawEntry.enabled : undefined;
    const requiresApproval =
      typeof rawEntry.requires_approval === 'boolean' ? rawEntry.requires_approval : undefined;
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
      ...(requiresApproval !== undefined ? { requires_approval: requiresApproval } : {}),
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
    });
  }

  return out;
}
