import { type NextRequest, NextResponse } from 'next/server';
import { appConfig } from '@/infra/config/env';
import {
  resolveLlmProvider,
  verifyModelWithLangChain,
} from '@/infra/llm-providers/langchain-model-factory';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { resolveRequestAuth } from '@/server/http/auth';
import { parseJsonBody, verifyModelSchema } from '@/server/http/validation';

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/sk-[a-zA-Z0-9_-]+/gi, '[REDACTED]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const startTime = Date.now();
    const parsed = await parseJsonBody(req, verifyModelSchema);
    if (!parsed.ok) return parsed.response;

    const auth = await resolveRequestAuth(req, parsed.data.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const cleanModel = parsed.data.model.trim();

    if (
      !cleanModel ||
      cleanModel.length > appConfig.llm.maxModelIdLength ||
      /\s/.test(cleanModel)
    ) {
      return NextResponse.json(
        {
          status: 'error',
          message: `Model ID must be a non-empty string up to ${appConfig.llm.maxModelIdLength} characters without whitespace.`,
        },
        { status: 400 }
      );
    }

    const { provider } = resolveLlmProvider(cleanModel);
    const hasProviderKey =
      provider === 'openai'
        ? Boolean(appConfig.llm.openaiApiKey || appConfig.llm.openrouterApiKey)
        : Boolean(appConfig.llm.openrouterApiKey);

    if (!hasProviderKey) {
      return NextResponse.json({
        status: 'error',
        model: cleanModel,
        provider,
        latency_ms: 0,
        message: `${
          provider === 'openai' ? 'OPENAI_API_KEY' : 'OPENROUTER_API_KEY'
        } is not configured on the server.`,
      });
    }

    try {
      const result = await verifyModelWithLangChain(cleanModel, appConfig.llm.verifyTimeoutMs);
      return NextResponse.json({
        status: 'online',
        model: cleanModel,
        provider: result.provider,
        latency_ms: result.latencyMs,
        reply_preview: result.replyPreview,
        message: `Verified (${result.provider}) in ${result.latencyMs}ms`,
      });
    } catch (err: unknown) {
      const latencyMs = Date.now() - startTime;
      const rawMsg = err instanceof Error ? err.message : String(err);
      return NextResponse.json({
        status: 'error',
        model: cleanModel,
        provider,
        latency_ms: latencyMs,
        message: `Model test failed: ${sanitizeErrorMessage(rawMsg)}`,
      });
    }
  });
}
