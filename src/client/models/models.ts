import type { ModelCatalogItem } from '../../shared';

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
 * Formats a full model ID into a concise badge label by stripping any `provider:`
 * or `vendor/` prefix (e.g. `openai:gpt-4o-mini` -> `gpt-4o-mini`).
 */
export function formatShortModelName(modelId?: string): string {
  const clean = typeof modelId === 'string' ? modelId.trim() : '';
  if (!clean) return 'default';

  let withoutProvider = clean;
  const colonIdx = clean.indexOf(':');
  if (colonIdx > 0) {
    const prefix = clean.slice(0, colonIdx).trim().toLowerCase();
    const rest = clean.slice(colonIdx + 1).trim();
    if (
      rest &&
      (prefix === 'openrouter' ||
        prefix === 'openai' ||
        prefix === 'anthropic' ||
        prefix === 'google')
    ) {
      withoutProvider = rest;
    }
  }

  const slashIdx = withoutProvider.indexOf('/');
  return slashIdx !== -1 && slashIdx < withoutProvider.length - 1
    ? withoutProvider.slice(slashIdx + 1)
    : withoutProvider;
}

/**
 * Returns a short uppercase provider badge (`OAI`, `ANT`, `GEM`, or `OR`) from the
 * model's explicit `provider:` prefix or catalog `provider` metadata.
 */
export function formatProviderBadge(provider?: string, modelId?: string): string {
  const cleanId = typeof modelId === 'string' ? modelId.trim().toLowerCase() : '';
  const colonIdx = cleanId.indexOf(':');
  const explicitPrefix = colonIdx > 0 ? cleanId.slice(0, colonIdx).trim() : '';
  const resolved = (explicitPrefix || provider || '').trim().toLowerCase();

  if (resolved === 'openai') return 'OAI';
  if (resolved === 'anthropic') return 'ANT';
  if (resolved === 'google') return 'GEM';
  return 'OR';
}
