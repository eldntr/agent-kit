import { NextRequest, NextResponse } from 'next/server';
import { PromptsRepository } from '@/system/db/catalog-repo';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const name = searchParams.get('name') || 'system_prompt';

    const content = await PromptsRepository.getPrompt(name);
    return NextResponse.json({
      name,
      content,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch prompt' },
      { status: 404 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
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
    return NextResponse.json(
      { error: err?.message || 'Failed to save prompt' },
      { status: 500 }
    );
  }
}

