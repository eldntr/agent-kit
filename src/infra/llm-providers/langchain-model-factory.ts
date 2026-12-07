import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { extractReasoningFromKwargs } from '../../shared';
import type { ManifestLlmProvider } from '../config/app-manifest';
import { appConfig, type EnvMap, loadConfig } from '../config/env';

const GLOBAL_LANGSMITH_SYNCED_KEY = '__agentKitLangSmithSynced';

/**
 * Mirrors declarative `observability` settings from `config/app.yaml` into standard
 * `LANGSMITH_*` environment variables when configured.
 */
export function syncLangSmithEnvironment(): void {
  const obs = appConfig.observability;
  if (obs.langsmithTracing && !process.env.LANGSMITH_TRACING) {
    process.env.LANGSMITH_TRACING = 'true';
  }
  if (obs.langsmithApiKey && !process.env.LANGSMITH_API_KEY) {
    process.env.LANGSMITH_API_KEY = obs.langsmithApiKey;
  }
  if (obs.langsmithProject && !process.env.LANGSMITH_PROJECT) {
    process.env.LANGSMITH_PROJECT = obs.langsmithProject;
  }
  if (obs.langsmithEndpoint && !process.env.LANGSMITH_ENDPOINT) {
    process.env.LANGSMITH_ENDPOINT = obs.langsmithEndpoint;
  }
  (globalThis as Record<string, unknown>)[GLOBAL_LANGSMITH_SYNCED_KEY] = true;
}

/**
 * Returns the default configured model ID from env or repository `config/app.yaml`.
 */
export function getDefaultModelId(env?: EnvMap): string {
  const cfg = env ? loadConfig(env) : appConfig;
  return cfg.llm.openrouterModel;
}

/**
 * Resolves provider + clean model ID, supporting explicit `provider:model` prefixes
 * (e.g., `openai:gpt-4o-mini` or `openrouter:deepseek/deepseek-chat`).
 */
export function resolveLlmProvider(
  rawModelId: string,
  defaultProvider: ManifestLlmProvider = appConfig.llm.provider
): { provider: ManifestLlmProvider; modelName: string } {
  const trimmed = (rawModelId || '').trim() || appConfig.llm.openrouterModel;
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const rest = trimmed.slice(colonIdx + 1).trim();
    if (
      rest &&
      (prefix === 'openrouter' ||
        prefix === 'openai' ||
        prefix === 'anthropic' ||
        prefix === 'google')
    ) {
      return { provider: prefix, modelName: rest };
    }
  }
  return { provider: defaultProvider, modelName: trimmed };
}

/**
 * Instantiates a LangChain `ChatOpenAI` model configured for OpenRouter or OpenAI direct.
 */
export function createLangChainChatModel(params: {
  model: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  streaming?: boolean;
}): BaseChatModel {
  if (!(globalThis as Record<string, unknown>)[GLOBAL_LANGSMITH_SYNCED_KEY]) {
    syncLangSmithEnvironment();
  }

  const { provider, modelName } = resolveLlmProvider(params.model);
  const cfg = appConfig.llm;
  const streaming = params.streaming ?? true;

  if (provider === 'anthropic' || provider === 'google') {
    throw new Error(
      `Provider '${provider}' requires installing '@langchain/${
        provider === 'anthropic' ? 'anthropic' : 'google-genai'
      }'. Currently '@langchain/openai' (OpenRouter & OpenAI) is enabled.`
    );
  }

  const nonStreamingFlags = streaming
    ? {}
    : { disableStreaming: true, tags: ['langsmith:nostream'] };

  if (provider === 'openai') {
    return new ChatOpenAI({
      model: modelName,
      apiKey: cfg.openaiApiKey || cfg.openrouterApiKey || 'missing-openai-api-key',
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      timeout: params.timeoutMs,
      maxRetries: params.maxRetries ?? cfg.maxRetries,
      streaming,
      streamUsage: true,
      ...nonStreamingFlags,
    });
  }

  return new ChatOpenAI({
    model: modelName,
    apiKey: cfg.openrouterApiKey || 'missing-openrouter-api-key',
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    timeout: params.timeoutMs,
    maxRetries: params.maxRetries ?? cfg.maxRetries,
    streaming,
    streamUsage: true,
    ...nonStreamingFlags,
    configuration: {
      baseURL: cfg.openrouterBaseUrl,
      defaultHeaders: {
        'HTTP-Referer': cfg.openrouterReferer,
        'X-Title': cfg.openrouterTitle,
      },
    },
  });
}

/**
 * Returns deduplicated ordered fallback model IDs excluding the primary model.
 */
export function buildFallbackModelList(
  primaryModel: string,
  candidates: ReadonlyArray<string> = appConfig.llm.fallbackModels
): string[] {
  const seen = new Set<string>([primaryModel.trim()]);
  const out: string[] = [];
  for (const raw of candidates) {
    const clean = (raw || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Builds LangSmith-compatible runnable metadata and tags for observability.
 */
export function buildLangSmithRunnableMetadata(meta: {
  sessionId?: string;
  userId?: string;
  model?: string;
  approvalMode?: string;
  depth?: number;
}): {
  runName: string;
  tags: string[];
  metadata: Record<string, string | number>;
} {
  const tags = ['agent-kit', `depth:${meta.depth ?? 0}`];
  if (meta.approvalMode) tags.push(`approval:${meta.approvalMode}`);

  const metadata: Record<string, string | number> = {
    user_id: meta.userId || 'default',
    depth: meta.depth ?? 0,
  };
  if (meta.sessionId) metadata.session_id = meta.sessionId;
  if (meta.model) metadata.model = meta.model;
  if (meta.approvalMode) metadata.approval_mode = meta.approvalMode;

  return {
    runName: meta.depth && meta.depth > 0 ? 'agent-kit-subagent' : 'agent-kit-turn',
    tags,
    metadata,
  };
}

/**
 * Extracts text from a LangChain AIMessage / response (including reasoning fallback fields).
 */
export function extractLangChainResponsePreview(response: {
  content?: unknown;
  text?: unknown;
  additional_kwargs?: Record<string, unknown>;
}): string {
  if (typeof response.text === 'string' && response.text.trim()) {
    return response.text.trim();
  }
  if (typeof response.content === 'string' && response.content.trim()) {
    return response.content.trim();
  }
  if (Array.isArray(response.content)) {
    const joined = response.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
    if (joined.trim()) return joined.trim();
  }
  const reasoning = extractReasoningFromKwargs(
    response.additional_kwargs as Record<string, unknown> | undefined
  )
    .join('\n')
    .trim();
  return reasoning;
}

/**
 * Verifies connectivity & model availability via LangChain `ChatOpenAI`.
 */
export async function verifyModelWithLangChain(
  modelId: string,
  timeoutMs: number = appConfig.llm.verifyTimeoutMs
): Promise<{
  provider: ManifestLlmProvider;
  model: string;
  latencyMs: number;
  replyPreview: string;
}> {
  const startedAt = Date.now();
  const { provider, modelName } = resolveLlmProvider(modelId);
  const chatModel = createLangChainChatModel({
    model: modelId,
    temperature: 0,
    maxTokens: 64,
    timeoutMs,
    maxRetries: 0,
    streaming: false,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  try {
    const aiMsg = await chatModel.invoke([new HumanMessage('Reply with OK.')], {
      signal: controller.signal,
      timeout: timeoutMs,
      tags: ['agent-kit', 'model-verify'],
      metadata: { model: modelName, provider },
    });
    const replyPreview = extractLangChainResponsePreview(aiMsg).slice(0, 80);
    return {
      provider,
      model: modelName,
      latencyMs: Date.now() - startedAt,
      replyPreview,
    };
  } finally {
    clearTimeout(timer);
  }
}
