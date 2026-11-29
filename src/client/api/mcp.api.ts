import type {
  McpCatalogResponse,
  McpServerBase,
  McpToolsStatusResponse,
  McpVerifyResult,
} from '../../shared';
import { requestJson } from './http';

export const mcpApi = {
  getMcpToolsStatus: (signal?: AbortSignal) =>
    requestJson<McpToolsStatusResponse>('/mcp/tools', { signal }),

  getMcpCatalog: (signal?: AbortSignal) =>
    requestJson<McpCatalogResponse>('/mcp/catalog', { signal }),

  verifyMcpServer: (server: Partial<McpServerBase>, signal?: AbortSignal) =>
    requestJson<McpVerifyResult>('/mcp/verify', {
      method: 'POST',
      body: JSON.stringify({ server }),
      signal,
    }),
};
