import type {
  ModelCatalogItem,
  ModelsListResponse,
  ModelVerifyResult,
} from '../../shared';
import { requestJson } from './http';

export const modelsApi = {
  listModels: (signal?: AbortSignal) =>
    requestJson<ModelsListResponse>('/models', { signal }),

  saveModel: (payload: {
    model_id: string;
    label?: string;
    description?: string;
  }) =>
    requestJson<{ success: boolean; model: ModelCatalogItem }>('/models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteModel: (modelId: string) =>
    requestJson<{ success: boolean; message?: string }>(
      `/models/${encodeURIComponent(modelId)}`,
      {
        method: 'DELETE',
      }
    ),

  verifyModel: (payload: { model: string }, signal?: AbortSignal) =>
    requestJson<ModelVerifyResult>('/models/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }),
};
