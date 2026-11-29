import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { appConfig } from '@/system/config/env';
import { PromptsRepository } from '@/system/db/catalog-repo';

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
    const body = await req.json().catch(() => ({}));
    const auth = await resolveRequestAuth(req, body?.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }
    if (
      appConfig.security.adminUsers.length > 0 &&
      !appConfig.security.adminUsers.includes(auth.userId.toLowerCase())
    ) {
      return NextResponse.json({ error: 'Forbidden: admin role required' }, { status: 403 });
    }

    const { name, content } = body;

    if (!name || typeof content !== 'string') {
      return NextResponse.json(
        { error: 'Field `name` dan `content` wajib diisi' },
        { status: 400 }
      );
    }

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
