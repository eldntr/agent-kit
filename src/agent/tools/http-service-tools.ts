import type {
  BuiltInToolOverride,
  BuiltInToolsConfig,
  DeclarativeHttpMethod,
  DeclarativeHttpToolSpec,
} from '../../shared';
import type { AgentRuntimePorts } from '../ports';
import type { AgentToolDefinition, BuildSessionToolsOptions } from './types';

const SAFE_HTTP_METHODS = new Set<DeclarativeHttpMethod>(['GET']);

const TEMPLATE_TOKEN_RE = /\{\{([a-zA-Z0-9_]+)\}\}/g;
const EXACT_TOKEN_RE = /^\{\{([a-zA-Z0-9_]+)\}\}$/;
const MAX_TEXT_RESPONSE_CHARS = 24_000;
const MAX_RESPONSE_BYTES = 512 * 1024;

function isUnsafePathSegmentValue(raw: string): boolean {
  const candidates = [raw];
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded !== raw) candidates.push(decoded);
  } catch {
    return true;
  }
  return candidates.some((val) => {
    const trimmed = val.trim();
    return (
      trimmed === '.' ||
      trimmed === '..' ||
      val.includes('/') ||
      val.includes('\\') ||
      val.includes('\0')
    );
  });
}

function interpolatePathTemplate(
  toolName: string,
  template: string,
  args: Record<string, unknown>
): { ok: true; path: string } | { ok: false; errorJson: string } {
  let invalidError: string | null = null;
  const rendered = template.replace(TEMPLATE_TOKEN_RE, (_full, key: string) => {
    if (invalidError) return '';
    const val = args[key];
    if (val === undefined || val === null) return '';
    const str = String(val);
    if (isUnsafePathSegmentValue(str)) {
      invalidError = JSON.stringify({
        error: `Invalid path parameter '${key}' for '${toolName}': path traversal is not allowed.`,
      });
      return '';
    }
    return encodeURIComponent(str);
  });
  return invalidError ? { ok: false, errorJson: invalidError } : { ok: true, path: rendered };
}

function interpolateString(template: string, args: Record<string, unknown>): string {
  return template.replace(TEMPLATE_TOKEN_RE, (_full, key: string) => {
    const val = args[key];
    if (val === undefined || val === null) return '';
    return String(val);
  });
}

function interpolateJsonTemplate(template: unknown, args: Record<string, unknown>): unknown {
  if (typeof template === 'string') {
    const exactMatch = template.match(EXACT_TOKEN_RE);
    if (exactMatch) {
      return args[exactMatch[1]] ?? null;
    }
    return interpolateString(template, args);
  }
  if (Array.isArray(template)) {
    return template.map((item) => interpolateJsonTemplate(item, args));
  }
  if (template && typeof template === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
      out[k] = interpolateJsonTemplate(v, args);
    }
    return out;
  }
  return template;
}

function resolveEndpointUrl(baseUrl: string, specPath?: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (!specPath) return cleanBase;

  const cleanPath = specPath.startsWith('/') ? specPath : `/${specPath}`;
  try {
    const parsedBase = new URL(cleanBase);
    const basePath = parsedBase.pathname.replace(/\/+$/, '');
    if (basePath && basePath !== '/' && cleanPath.startsWith(`${basePath}/`)) {
      return `${parsedBase.origin}${cleanPath}`;
    }
    if (basePath && cleanPath === basePath) {
      return cleanBase;
    }
  } catch {
    // Fall back to direct concatenation if URL parsing fails
  }
  return `${cleanBase}${cleanPath}`;
}

function getByDotPath(root: unknown, dotPath: string): unknown {
  let cursor = root;
  for (const segment of dotPath.split('.').filter(Boolean)) {
    if (cursor === null || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function pickProjectedFields(
  row: unknown,
  pickFields: Readonly<Record<string, string>>
): Record<string, unknown> {
  if (!row || typeof row !== 'object') return { value: row };
  const out: Record<string, unknown> = {};
  for (const [targetKey, sourceExpr] of Object.entries(pickFields)) {
    const candidates = sourceExpr
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    let chosen: unknown;
    for (const candidate of candidates) {
      const val = getByDotPath(row, candidate);
      if (val !== undefined && val !== null && val !== '') {
        chosen = val;
        break;
      }
    }
    if (chosen !== undefined) {
      out[targetKey] = chosen;
    }
  }
  return out;
}

function buildToolJsonSchema(entry: BuiltInToolOverride): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  if (entry.parameters) {
    for (const [paramName, paramSpec] of Object.entries(entry.parameters)) {
      properties[paramName] = {
        type: paramSpec.type || 'string',
        ...(paramSpec.description ? { description: paramSpec.description } : {}),
        ...(paramSpec.enum && paramSpec.enum.length > 0 ? { enum: [...paramSpec.enum] } : {}),
        ...(paramSpec.default !== undefined ? { default: paramSpec.default } : {}),
      };
      if (paramSpec.required) {
        required.push(paramName);
      }
    }
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function resolveArgsWithDefaults(
  rawArgs: Record<string, unknown>,
  entry: BuiltInToolOverride
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...(rawArgs || {}) };
  if (entry.parameters) {
    for (const [paramName, paramSpec] of Object.entries(entry.parameters)) {
      if (merged[paramName] === undefined && paramSpec.default !== undefined) {
        merged[paramName] = paramSpec.default;
      }
    }
  }
  return merged;
}

export type BuiltHttpRequest =
  | {
      ok: true;
      url: URL;
      headers: Headers;
      body?: string;
    }
  | { ok: false; errorJson: string };

/**
 * Pure request builder: validates path parameters against traversal, builds query params/headers/body,
 * and enforces SSRF checks when `shouldEnforceSsrf` is enabled.
 */
export async function buildHttpRequest(
  toolName: string,
  spec: DeclarativeHttpToolSpec,
  args: Record<string, unknown>,
  baseUrl: string,
  shouldEnforceSsrf: boolean,
  outboundGuard: Pick<AgentRuntimePorts['outboundGuard'], 'assertSafeUrl'>
): Promise<BuiltHttpRequest> {
  if (!baseUrl) {
    return {
      ok: false,
      errorJson: JSON.stringify({ error: `Tool '${toolName}' has no target URL configured.` }),
    };
  }

  let interpolatedPath: string | undefined;
  if (spec.path) {
    const pathRes = interpolatePathTemplate(toolName, spec.path, args);
    if (!pathRes.ok) return pathRes;
    interpolatedPath = pathRes.path;
  }

  const endpointStr = resolveEndpointUrl(baseUrl, interpolatedPath);

  let targetUrl: URL;
  try {
    targetUrl = shouldEnforceSsrf
      ? await outboundGuard.assertSafeUrl(endpointStr)
      : new URL(endpointStr);
  } catch (err: unknown) {
    return {
      ok: false,
      errorJson: JSON.stringify({
        error: `Blocked or invalid URL for '${toolName}': ${
          err instanceof Error ? err.message : String(err)
        }`,
      }),
    };
  }

  if (spec.query_params) {
    for (const [qKey, qTemplate] of Object.entries(spec.query_params)) {
      const exactMatch = qTemplate.match(EXACT_TOKEN_RE);
      if (exactMatch) {
        const val = args[exactMatch[1]];
        if (val !== undefined && val !== null && String(val) !== '') {
          targetUrl.searchParams.set(qKey, String(val));
        }
        continue;
      }
      const rendered = interpolateString(qTemplate, args);
      if (rendered) {
        targetUrl.searchParams.set(qKey, rendered);
      }
    }
  }

  const headers = new Headers();
  if (spec.headers) {
    for (const [hKey, hTemplate] of Object.entries(spec.headers)) {
      const rendered = interpolateString(hTemplate, args).trim();
      if (rendered) {
        headers.set(hKey, rendered);
      }
    }
  }

  let bodyStr: string | undefined;
  if (spec.body !== undefined && spec.method !== 'GET' && spec.method !== 'DELETE') {
    const renderedBody = interpolateJsonTemplate(spec.body, args);
    bodyStr = typeof renderedBody === 'string' ? renderedBody : JSON.stringify(renderedBody);
    if (!headers.has('content-type')) {
      headers.set('Content-Type', 'application/json');
    }
  }

  return {
    ok: true,
    url: targetUrl,
    headers,
    body: bodyStr,
  };
}

/**
 * Pure response shaper handling JSON vs text detection, `response_path`, array limit, and `pick_fields`.
 */
export function shapeHttpResponse(
  rawText: string,
  contentType: string,
  spec: DeclarativeHttpToolSpec,
  args: Record<string, unknown>,
  defaultLimit?: number
): string {
  const trimmed = rawText.trim();
  const looksJson =
    contentType.includes('application/json') || trimmed.startsWith('{') || trimmed.startsWith('[');

  if (!looksJson) {
    return trimmed.slice(0, MAX_TEXT_RESPONSE_CHARS);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return trimmed.slice(0, MAX_TEXT_RESPONSE_CHARS);
  }

  let payload = spec.response_path ? getByDotPath(parsed, spec.response_path) : parsed;
  if (Array.isArray(payload)) {
    const limitKey = spec.limit_param;
    const rawLimit = limitKey ? Number(args[limitKey] ?? defaultLimit) : Number(defaultLimit);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      payload = payload.slice(0, Math.trunc(rawLimit));
    }
    if (spec.pick_fields) {
      payload = (payload as unknown[]).map((row) => pickProjectedFields(row, spec.pick_fields!));
    }
  }

  if (spec.response_path) {
    const leafKey = spec.response_path.split('.').pop() || 'results';
    return JSON.stringify({
      ...(args.query !== undefined ? { query: args.query } : {}),
      [leafKey]: payload ?? [],
    });
  }

  return JSON.stringify(payload);
}

/**
 * Reads a streaming HTTP response body up to `maxBytes` to prevent unbounded memory allocation (OOM).
 */
export async function readBoundedResponseText(
  res: Response,
  maxBytes = MAX_RESPONSE_BYTES
): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) {
    const fallback = await res.text();
    if (fallback.length <= maxBytes) {
      return { text: fallback, truncated: false };
    }
    return { text: fallback.slice(0, maxBytes), truncated: true };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytesRead = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBytes - bytesRead;
      if (value.byteLength > remaining) {
        if (remaining > 0) {
          chunks.push(decoder.decode(value.subarray(0, remaining), { stream: false }));
          bytesRead += remaining;
        }
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }

      chunks.push(decoder.decode(value, { stream: true }));
      bytesRead += value.byteLength;
    }
  } finally {
    if (!truncated) {
      chunks.push(decoder.decode());
    }
  }

  return { text: chunks.join(''), truncated };
}

async function resolveServiceTarget(
  spec: DeclarativeHttpToolSpec,
  ports: Pick<AgentRuntimePorts, 'services'>
): Promise<
  | {
      ok: true;
      baseUrl: string;
      timeoutMs: number;
      defaultLimit?: number;
      shouldEnforceSsrf: boolean;
    }
  | { ok: false; errorJson: string }
> {
  if (!spec.service) {
    return {
      ok: true,
      baseUrl: spec.url || '',
      timeoutMs: spec.timeout_ms ?? 10_000,
      shouldEnforceSsrf: true,
    };
  }
  const service = await ports.services.getService(spec.service);
  if (!service) {
    return {
      ok: false,
      errorJson: JSON.stringify({
        error: `Service '${spec.service}' is not configured or inactive.`,
      }),
    };
  }
  return {
    ok: true,
    baseUrl: service.url,
    timeoutMs: spec.timeout_ms ?? service.timeout_ms,
    defaultLimit: service.default_limit,
    shouldEnforceSsrf: !service.is_system,
  };
}

async function executeDeclarativeHttpTool(
  toolName: string,
  entry: BuiltInToolOverride,
  spec: DeclarativeHttpToolSpec,
  rawArgs: Record<string, unknown>,
  ports: Pick<AgentRuntimePorts, 'services' | 'outboundGuard'>,
  options?: BuildSessionToolsOptions
): Promise<string> {
  const args = resolveArgsWithDefaults(rawArgs, entry);
  const target = await resolveServiceTarget(spec, ports);
  if (!target.ok) return target.errorJson;

  const req = await buildHttpRequest(
    toolName,
    spec,
    args,
    target.baseUrl,
    target.shouldEnforceSsrf,
    ports.outboundGuard
  );
  if (!req.ok) return req.errorJson;

  const timeoutSig = AbortSignal.timeout(target.timeoutMs);
  const signal = options?.signal ? AbortSignal.any([options.signal, timeoutSig]) : timeoutSig;

  try {
    const res = await fetch(req.url.toString(), {
      method: spec.method,
      headers: req.headers,
      ...(req.body !== undefined ? { body: req.body } : {}),
      ...(target.shouldEnforceSsrf ? { redirect: 'error' as const } : {}),
      signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const { text } = await readBoundedResponseText(res);
    if (!res.ok) {
      return JSON.stringify({
        error: `HTTP ${res.status} ${res.statusText} from '${toolName}'`,
        details: text.slice(0, 600),
      });
    }
    return shapeHttpResponse(text, contentType, spec, args, target.defaultLimit);
  } catch (err: unknown) {
    return JSON.stringify({
      error: `${toolName} failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

/**
 * Generates executable `AgentToolDefinition` objects from any enabled YAML entry
 * declaring an `http:` specification.
 */
export function buildDeclarativeHttpTools(
  toolsConfig: BuiltInToolsConfig,
  ports: Pick<AgentRuntimePorts, 'services' | 'outboundGuard'>,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  const tools: AgentToolDefinition[] = [];

  for (const [name, entry] of Object.entries(toolsConfig)) {
    if (entry.enabled === false || !entry.http) continue;
    const spec = entry.http;

    tools.push({
      name,
      description: entry.description || `Calls ${spec.method} ${spec.service || spec.url}`,
      parameters: buildToolJsonSchema(entry),
      domain: entry.domain || 'http',
      requiresApproval:
        typeof entry.requires_approval === 'boolean'
          ? entry.requires_approval
          : !SAFE_HTTP_METHODS.has(spec.method),
      execute: (args) => executeDeclarativeHttpTool(name, entry, spec, args, ports, options),
    });
  }

  return tools;
}
