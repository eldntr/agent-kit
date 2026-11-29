import OpenAI from 'openai';
import { appConfig, loadConfig, type EnvMap } from '../system/config/env';

type LlmProvider = 'openrouter';

/**
 * Returns the default OpenRouter model ID from config or an explicit env override.
 */
export function getDefaultModelId(env?: EnvMap): string {
  const cfg = env ? loadConfig(env) : appConfig;
  return cfg.llm.openrouterModel;
}

/**
 * Creates OpenAI-compatible client configured for OpenRouter.
 */
export function createOpenAIClient(): {
  client: OpenAI;
  model: string;
  provider: LlmProvider;
} {
  const cfg = appConfig;

  return {
    client: new OpenAI({
      apiKey: cfg.llm.openrouterApiKey || 'missing-openrouter-api-key',
      baseURL: cfg.llm.openrouterBaseUrl,
      defaultHeaders: {
        'HTTP-Referer': cfg.llm.openrouterReferer,
        'X-Title': cfg.llm.openrouterTitle,
      },
    }),
    model: cfg.llm.openrouterModel,
    provider: 'openrouter',
  };
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'APIUserAbortError') {
      return true;
    }
    if (err.message.toLowerCase().includes('aborted')) {
      return true;
    }
  }
  return false;
}

export function isRetryableLlmError(err: unknown): boolean {
  if (isAbortError(err)) return false;
  if (!err || typeof err !== 'object') return false;

  const anyErr = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = typeof anyErr.status === 'number' ? anyErr.status : 0;
  if ([408, 429, 500, 502, 503, 504, 529].includes(status)) {
    return true;
  }

  const code = typeof anyErr.code === 'string' ? anyErr.code : '';
  if (['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(code)) {
    return true;
  }

  const msg = typeof anyErr.message === 'string' ? anyErr.message.toLowerCase() : '';
  return (
    msg.includes('rate limit') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed') ||
    msg.includes('429') ||
    msg.includes('502') ||
    msg.includes('503')
  );
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface CreateResilientStreamParams {
  client: OpenAI;
  primaryModel: string;
  fallbackModels: ReadonlyArray<string>;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
  temperature: number;
  signal?: AbortSignal;
  maxRetries: number;
  baseDelayMs: number;
  onStatus?: (message: string) => void;
}

/**
 * Opens an OpenAI-compatible SSE completion stream with abort-aware exponential backoff
 * and automatic model fallback across configured models.
 */
export async function createStreamWithRetryAndFallback(
  params: CreateResilientStreamParams
): Promise<{
  stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
  modelUsed: string;
  fallbackUsed: boolean;
}> {
  const candidates: string[] = [];
  for (const m of [params.primaryModel, ...params.fallbackModels]) {
    const clean = typeof m === 'string' ? m.trim() : '';
    if (clean && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  }

  let lastErr: unknown;

  for (let mIdx = 0; mIdx < candidates.length; mIdx++) {
    const modelId = candidates[mIdx];
    const isFallback = mIdx > 0;
    if (isFallback) {
      params.onStatus?.(`Primary model failed; falling back to ${modelId}`);
    }

    for (let attempt = 0; attempt <= params.maxRetries; attempt++) {
      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      try {
        const stream = await params.client.chat.completions.create(
          {
            model: modelId,
            messages: params.messages,
            tools:
              params.tools && params.tools.length > 0 ? params.tools : undefined,
            temperature: params.temperature,
            stream: true,
            stream_options: { include_usage: true },
          },
          params.signal ? { signal: params.signal } : undefined
        );

        return { stream, modelUsed: modelId, fallbackUsed: isFallback };
      } catch (err) {
        lastErr = err;
        if (isAbortError(err) || params.signal?.aborted) {
          throw err;
        }
        const canRetry = isRetryableLlmError(err) && attempt < params.maxRetries;
        if (canRetry) {
          const jitter = Math.floor(Math.random() * 150);
          const delayMs = params.baseDelayMs * Math.pow(2, attempt) + jitter;
          params.onStatus?.(
            `Temporary upstream error on ${modelId}; retrying (${attempt + 1}/${params.maxRetries}) in ${delayMs}ms...`
          );
          await sleepAbortable(delayMs, params.signal);
          continue;
        }
        break;
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
