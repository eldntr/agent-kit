import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { appConfig } from '@/system/config/env';
import { PromptsRepository } from '@/system/db/catalog-repo';
import { parseJsonBody, savePromptSchema } from '@/system/http/validation';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const name = searchParams.get('name') || 'system_prompt';

    const content = await PromptsRepository.getPrompt(name);
    return NextResponse.json({
      name,
      content,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to fetch prompt' }, { status: 404 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, savePromptSchema);
    if (!parsed.ok) return parsed.response;

    const auth = await resolveRequestAuth(req, parsed.data.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }
    if (
      appConfig.security.adminUsers.length > 0 &&
      !appConfig.security.adminUsers.includes(auth.userId.toLowerCase())
    ) {
      return NextResponse.json({ error: 'Forbidden: admin role required' }, { status: 403 });
    }

    const { name, content } = parsed.data;

    await PromptsRepository.savePrompt(name, content);
    return NextResponse.json({
      success: true,
      name,
      message: 'Prompt berhasil disimpan',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to save prompt' }, { status: 500 });
  }
}
