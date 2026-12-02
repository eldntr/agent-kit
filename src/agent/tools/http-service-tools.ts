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

function interpolateString(
  template: string,
  args: Record<string, unknown>,
  encodeValues = false
): string {
  return template.replace(TEMPLATE_TOKEN_RE, (_full, key: string) => {
    const val = args[key];
    if (val === undefined || val === null) return '';
    const str = String(val);
    return encodeValues ? encodeURIComponent(str) : str;
  });
}

function interpolateJsonTemplate(template: unknown, args: Record<string, unknown>): unknown {
  if (typeof template === 'string') {
    const exactMatch = template.match(EXACT_TOKEN_RE);
    if (exactMatch) {
      return args[exactMatch[1]] ?? null;
    }
    return interpolateString(template, args, false);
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

function buildToolJsonSchema(entry: BuiltInToolOverride): Record<string, any> {
  const properties: Record<string, any> = {};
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

async function executeDeclarativeHttpTool(
  toolName: string,
  entry: BuiltInToolOverride,
  spec: DeclarativeHttpToolSpec,
  rawArgs: Record<string, unknown>,
  ports: Pick<AgentRuntimePorts, 'services' | 'outboundGuard'>,
  options?: BuildSessionToolsOptions
): Promise<string> {
  const args = resolveArgsWithDefaults(rawArgs, entry);

  let baseUrl = spec.url || '';
  let timeoutMs = spec.timeout_ms ?? 10_000;
  let defaultLimit: number | undefined;
  let shouldEnforceSsrf = true;

  if (spec.service) {
    const service = await ports.services.getService(spec.service);
    if (!service) {
      return JSON.stringify({
        error: `Service '${spec.service}' is not configured or inactive.`,
      });
    }
    baseUrl = service.url;
    timeoutMs = spec.timeout_ms ?? service.timeout_ms;
    defaultLimit = service.default_limit;
    shouldEnforceSsrf = !service.is_system;
  }

  if (!baseUrl) {
    return JSON.stringify({ error: `Tool '${toolName}' has no target URL configured.` });
  }

  const interpolatedPath = spec.path ? interpolateString(spec.path, args, true) : undefined;
  const endpointStr = resolveEndpointUrl(baseUrl, interpolatedPath);

  let targetUrl: URL;
  try {
    targetUrl = shouldEnforceSsrf
      ? await ports.outboundGuard.assertSafeUrl(endpointStr)
      : new URL(endpointStr);
  } catch (err: unknown) {
    return JSON.stringify({
      error: `Blocked or invalid URL for '${toolName}': ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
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
      const rendered = interpolateString(qTemplate, args, false);
      if (rendered) {
        targetUrl.searchParams.set(qKey, rendered);
      }
    }
  }

  const headers: Record<string, string> = {};
  if (spec.headers) {
    for (const [hKey, hTemplate] of Object.entries(spec.headers)) {
      const rendered = interpolateString(hTemplate, args, false).trim();
      if (rendered) {
        headers[hKey] = rendered;
      }
    }
  }

  let bodyStr: string | undefined;
  if (spec.body !== undefined && spec.method !== 'GET' && spec.method !== 'DELETE') {
    const renderedBody = interpolateJsonTemplate(spec.body, args);
    bodyStr = typeof renderedBody === 'string' ? renderedBody : JSON.stringify(renderedBody);
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
  }

  const timeoutSig = AbortSignal.timeout(timeoutMs);
  const signal = options?.signal ? AbortSignal.any([options.signal, timeoutSig]) : timeoutSig;

  try {
    const res = await fetch(targetUrl.toString(), {
      method: spec.method,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(bodyStr !== undefined ? { body: bodyStr } : {}),
      ...(shouldEnforceSsrf ? { redirect: 'error' as const } : {}),
      signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const rawText = await res.text();

    if (!res.ok) {
      return JSON.stringify({
        error: `HTTP ${res.status} ${res.statusText} from '${toolName}'`,
        details: rawText.slice(0, 600),
      });
    }

    const trimmed = rawText.trim();
    const looksJson =
      contentType.includes('application/json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');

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
