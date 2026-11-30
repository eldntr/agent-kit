import type { AgentRuntimePorts } from '../ports';
import type { AgentToolDefinition, BuildSessionToolsOptions } from './types';

const MAX_FETCH_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_CHARS = 12_000;
const FETCH_TIMEOUT_MS = 15_000;

/**
 * Strips `<script>`, `<style>`, HTML tags, and collapses excessive whitespace into readable text.
 */
export function extractReadableTextFromHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildWebTools(
  ports: Pick<AgentRuntimePorts, 'outboundGuard'>,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  return [
    {
      name: 'web_fetch',
      domain: 'web',
      requiresApproval: false,
      description:
        'Fetches and reads readable text or JSON content from any public http:// or https:// web page or API endpoint (with SSRF protection).',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Public http:// or https:// URL to fetch.',
          },
          max_chars: {
            type: 'integer',
            description: 'Maximum characters to return (default 12000, max 40000).',
          },
        },
        required: ['url'],
      },
      execute: async ({ url, max_chars }) => {
        try {
          const safeUrl = await ports.outboundGuard.assertSafeUrl(String(url || ''));
          const limitChars = Math.max(
            500,
            Math.min(40_000, Math.trunc(Number(max_chars) || DEFAULT_MAX_CHARS))
          );

          const timeoutSig = AbortSignal.timeout(FETCH_TIMEOUT_MS);
          const signal = options?.signal
            ? AbortSignal.any([options.signal, timeoutSig])
            : timeoutSig;

          const res = await fetch(safeUrl.toString(), {
            method: 'GET',
            headers: {
              Accept: 'text/html, application/json, text/plain;q=0.9, */*;q=0.5',
            },
            redirect: 'error',
            signal,
          });

          if (!res.ok) {
            return JSON.stringify({
              error: `web_fetch HTTP ${res.status}: ${res.statusText}`,
              url: safeUrl.toString(),
            });
          }

          const declaredLen = Number(res.headers.get('content-length') || '0');
          if (Number.isFinite(declaredLen) && declaredLen > MAX_FETCH_BYTES) {
            return JSON.stringify({
              error: 'Response exceeds 2MB web_fetch safety limit.',
              url: safeUrl.toString(),
            });
          }

          const rawText = (await res.text()).slice(0, MAX_FETCH_BYTES);
          const contentType = (res.headers.get('content-type') || '').toLowerCase();

          let readable = rawText.trim();
          if (
            contentType.includes('application/json') ||
            readable.startsWith('{') ||
            readable.startsWith('[')
          ) {
            try {
              readable = JSON.stringify(JSON.parse(readable), null, 2);
            } catch {
              // Keep raw text when body is partial/non-JSON
            }
          } else if (contentType.includes('text/html') || /<html|<body|<head/i.test(readable)) {
            readable = extractReadableTextFromHtml(readable);
          }

          const truncated = readable.length > limitChars;
          const content = truncated
            ? `${readable.slice(0, limitChars)}\n... [truncated ${readable.length - limitChars} chars]`
            : readable;

          return JSON.stringify({
            url: safeUrl.toString(),
            content_type: contentType || 'unknown',
            truncated,
            content,
          });
        } catch (err: unknown) {
          return JSON.stringify({
            error: `web_fetch failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      },
    },
  ];
}

/**
 * Code fallback for `serp_search` used only when `config/tools.yaml` does not define
 * a declarative `http:` entry for `serp_search`.
 */
export function buildSerpFallbackTool(
  ports: Pick<AgentRuntimePorts, 'services'>,
  options?: BuildSessionToolsOptions
): AgentToolDefinition {
  return {
    name: 'serp_search',
    domain: 'web',
    requiresApproval: false,
    description:
      'Searches the live web and news via the configured SERP search service for news, documentation, events, or general facts.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query string.',
        },
        limit: {
          type: 'integer',
          description: 'Max results to return (default 5).',
        },
      },
      required: ['query'],
    },
    execute: async ({ query, limit, max_results }) => {
      try {
        const service = await ports.services.getService('serp');
        if (!service) {
          return JSON.stringify({
            error: 'SERP service is not configured or inactive.',
          });
        }
        const defaultLimit = service.default_limit ?? 5;
        const maxRes = Number(max_results || limit || defaultLimit);
        const serpBaseUrl = service.url;
        const endpoint = serpBaseUrl.endsWith('/api/v1')
          ? `${serpBaseUrl}/search`
          : `${serpBaseUrl}/api/v1/search`;
        const url = new URL(endpoint);
        url.searchParams.set('q', String(query || ''));
        url.searchParams.set('num_results', String(maxRes));
        const timeoutSig = AbortSignal.timeout(service.timeout_ms);
        const signal = options?.signal ? AbortSignal.any([options.signal, timeoutSig]) : timeoutSig;
        const res = await fetch(url.toString(), { signal });
        if (!res.ok) {
          return `SERP HTTP ${res.status}: ${res.statusText}`;
        }
        const data = await res.json();
        const results = (data.results || []).slice(0, maxRes).map((r: any) => ({
          title: r.title,
          url: r.url,
          snippet: r.content || r.snippet,
        }));
        return JSON.stringify({ query, results });
      } catch (err: any) {
        return JSON.stringify({
          error: `SERP search failed: ${err?.message || err}`,
        });
      }
    },
  };
}
