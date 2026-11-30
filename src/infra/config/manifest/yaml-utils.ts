import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { resolveEnvTemplates } from '../../db/seed-loader';

export type ManifestEnv = Record<string, string | undefined>;

export interface CachedManifest<T> {
  configDir: string;
  filePath: string | null;
  mtimeMs: number;
  value: T;
}

const warnedMessages = new Set<string>();

export function warnOnce(key: string, message: string, err?: unknown): void {
  if (warnedMessages.has(key)) return;
  warnedMessages.add(key);
  if (err !== undefined) {
    console.warn(message, err);
  } else {
    console.warn(message);
  }
}

export function clearManifestWarnings(): void {
  warnedMessages.clear();
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function optionalNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function readYamlText(value: unknown, fallback: string): string {
  return optionalNonEmptyString(value) ?? fallback;
}

export function readYamlUrl(value: unknown, fallback: string): string {
  const cleaned = optionalNonEmptyString(value);
  return cleaned ? cleaned.replace(/\/+$/, '') : fallback;
}

export function readYamlStringArray(value: unknown, fallback: ReadonlyArray<string>): string[] {
  if (!Array.isArray(value)) return [...fallback];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

export function readYamlBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes') return true;
    if (clean === 'false' || clean === '0' || clean === 'no') return false;
  }
  return fallback;
}

export function readYamlInt(value: unknown, fallback: number, min = 1): number {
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

export function readYamlFloat(value: unknown, fallback: number, min = 0, max?: number): number {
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

export function resolveYamlFile(configDir: string, baseName: string): string | null {
  for (const ext of ['.yaml', '.yml']) {
    const candidate = path.join(configDir, `${baseName}${ext}`);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

export function parseYamlFile(filePath: string, env: ManifestEnv): Record<string, unknown> | null {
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
    warnOnce(`parse:${filePath}`, `[Config] Failed to parse YAML manifest ${filePath}:`, err);
    return null;
  }
}

/**
 * Resolves the config manifest directory (`<cwd>/config` by default, or `CONFIG_DIR`).
 */
export function getConfigDir(cwd = process.cwd(), env: ManifestEnv = process.env): string {
  const configured = optionalNonEmptyString(env.CONFIG_DIR);
  if (configured) {
    return path.isAbsolute(configured) ? path.normalize(configured) : path.resolve(cwd, configured);
  }
  return path.join(cwd, 'config');
}
