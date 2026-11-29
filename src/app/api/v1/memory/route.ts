import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { UserMemoryRepository } from '@/system/db/chat-repo';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const query = req.nextUrl.searchParams.get('q') || '';
    const memories = query.trim()
      ? await UserMemoryRepository.searchMemories(auth.userId, query, 50)
      : await UserMemoryRepository.listMemories(auth.userId, 50);

    return NextResponse.json({
      success: true,
      memories,
      total: memories.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to list memories' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const auth = await resolveRequestAuth(req, body?.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const content = typeof body?.content === 'string' ? body.content.trim() : '';
    if (!content) {
      return NextResponse.json(
        { error: 'Memory content is required' },
        { status: 400 }
      );
    }

    const record = await UserMemoryRepository.saveMemory({
      userId: auth.userId,
      content,
      category: typeof body?.category === 'string' ? body.category : undefined,
      tags: Array.isArray(body?.tags) ? body.tags : undefined,
    });

    return NextResponse.json({
      success: true,
      memory: record,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to save memory' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const target =
      req.nextUrl.searchParams.get('id') ||
      req.nextUrl.searchParams.get('q') ||
      '';
    if (!target.trim()) {
      return NextResponse.json(
        { error: 'Query param `id` or `q` is required' },
        { status: 400 }
      );
    }

    const deletedCount = await UserMemoryRepository.deleteMemory(
      target,
      auth.userId
    );
    return NextResponse.json({
      success: deletedCount > 0,
      deleted_count: deletedCount,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to delete memory' },
      { status: 500 }
    );
  }
}
