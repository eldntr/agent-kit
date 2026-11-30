import { type NextRequest, NextResponse } from 'next/server';
import { createOpenAIClient } from '@/infra/llm-providers/openai-client';
import { resolveRequestAuth } from '@/server/http/auth';
import { appConfig } from '@/infra/config/env';
import { AppError, withApiHandler } from '@/server/http/api-handler';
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

    const provider = 'openrouter' as const;

    if (!appConfig.llm.openrouterApiKey) {
      return NextResponse.json({
        status: 'error',
        model: cleanModel,
        provider,
        latency_ms: 0,
        message: 'OPENROUTER_API_KEY is not configured on the server.',
      });
    }

    try {
      const { client } = createOpenAIClient();
      const completion = await client.chat.completions.create(
        {
          model: cleanModel,
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          max_tokens: 64,
          temperature: 0,
        },
        { timeout: appConfig.llm.verifyTimeoutMs }
      );

      const latencyMs = Date.now() - startTime;
      const msg = completion.choices?.[0]?.message as
        | { content?: unknown; reasoning_content?: unknown; reasoning?: unknown }
        | undefined;
      const rawContent =
        typeof msg?.content === 'string' && msg.content.trim()
          ? msg.content
          : typeof msg?.reasoning_content === 'string' && msg.reasoning_content.trim()
            ? msg.reasoning_content
            : typeof msg?.reasoning === 'string'
              ? msg.reasoning
              : '';
      const replyPreview = rawContent.trim().slice(0, 80);

      return NextResponse.json({
        status: 'online',
        model: cleanModel,
        provider,
        latency_ms: latencyMs,
        reply_preview: replyPreview,
        message: `Verified (${provider}) in ${latencyMs}ms`,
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
