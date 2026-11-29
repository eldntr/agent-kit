import { ServicesRepository } from '../../system/db/catalog-repo';
import type { AgentToolDefinition, BuildSessionToolsOptions } from './types';

export function buildSearchTools(
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  return [
    {
      name: 'serp_search',
      description:
        'Searches the live web and news via local SearXNG SERP engine for news, macro events, token unlocks, or general facts.',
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
          const service = await ServicesRepository.getService('serp');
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
          const signal = options?.signal
            ? AbortSignal.any([options.signal, timeoutSig])
            : timeoutSig;
          const res = await fetch(url.toString(), { signal });
          if (!res.ok) {
            return `SERP HTTP ${res.status}: ${res.statusText}`;
          }
          const data = await res.json();
          const results = (data.results || [])
            .slice(0, maxRes)
            .map((r: any) => ({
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
    },
  ];
}
