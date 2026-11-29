import type { ModelCatalogItem } from '../../../shared';

export const DEFAULT_MODEL_ID = 'deepseek/deepseek-chat';

export const FALLBACK_MODELS: ModelCatalogItem[] = [
  {
    model_id: 'deepseek/deepseek-chat',
    label: 'DeepSeek Chat V3',
    provider: 'openrouter',
    description: 'Default cost-effective general & quantitative model',
    is_default: true,
    is_system: true,
    is_active: true,
  },
  {
    model_id: 'inclusionai/ling-3.0-flash',
    label: 'Ling 3.0 Flash',
    provider: 'openrouter',
    description: 'Fast reasoning model',
    is_system: true,
    is_active: true,
  },
  {
    model_id: 'anthropic/claude-3.5-sonnet',
    label: 'Claude 3.5 Sonnet',
    provider: 'openrouter',
    description: 'Deep quantitative analysis & reasoning',
    is_system: true,
    is_active: true,
  },
  {
    model_id: 'google/gemini-2.0-flash-001',
    label: 'Gemini 2.0 Flash',
    provider: 'openrouter',
    description: 'Low-latency multimodal & tool calling',
    is_system: true,
    is_active: true,
  },
  {
    model_id: 'meta-llama/llama-3.3-70b-instruct',
    label: 'Llama 3.3 70B Instruct',
    provider: 'openrouter',
    description: 'Open-weights 70B instruction model',
    is_system: true,
    is_active: true,
  },
  {
    model_id: 'qwen/qwen-2.5-72b-instruct',
    label: 'Qwen 2.5 72B Instruct',
    provider: 'openrouter',
    description: 'Strong math & structured output',
    is_system: true,
    is_active: true,
  },
];

/**
 * Formats a full model ID into a concise badge label by stripping its vendor prefix.
 */
export function formatShortModelName(modelId?: string): string {
  const clean = typeof modelId === 'string' ? modelId.trim() : '';
  if (!clean) return 'default';
  const slashIdx = clean.indexOf('/');
  return slashIdx !== -1 && slashIdx < clean.length - 1
    ? clean.slice(slashIdx + 1)
    : clean;
}
