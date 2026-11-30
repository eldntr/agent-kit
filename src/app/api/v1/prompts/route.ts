import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { appConfig } from '@/infra/config/env';
import { PromptsRepository } from '@/infra/db/catalog-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, savePromptSchema } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { searchParams } = new URL(req.url);
    const name = searchParams.get('name') || 'system_prompt';

    const content = await PromptsRepository.getPrompt(name);
    return NextResponse.json({
      name,
      content,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, savePromptSchema);
    if (!parsed.ok) return parsed.response;

    const auth = await resolveRequestAuth(req, parsed.data.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }
    if (
      appConfig.security.adminUsers.length > 0 &&
      !appConfig.security.adminUsers.includes(auth.userId.toLowerCase())
    ) {
      throw new AppError(403, 'FORBIDDEN', 'Forbidden: admin role required');
    }

    const { name, content } = parsed.data;

    await PromptsRepository.savePrompt(name, content);
    return NextResponse.json({
      success: true,
      name,
      message: 'Prompt berhasil disimpan',
    });
  });
}
