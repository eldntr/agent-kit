import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { UserMemoryRepository } from '@/infra/db/chat-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, saveMemorySchema } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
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
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    try {
      const parsed = await parseJsonBody(req, saveMemorySchema);
      if (!parsed.ok) return parsed.response;

      const body = parsed.data;
      const auth = await resolveRequestAuth(req, body.user_id);
      if (auth.error) {
        return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
      }

      const record = await UserMemoryRepository.saveMemory({
        userId: auth.userId,
        content: body.content,
        category: body.category,
        tags: body.tags,
      });

      return NextResponse.json({
        success: true,
        memory: record,
      });
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Failed to save memory' }, { status: 400 });
    }
  });
}

export async function DELETE(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const target = req.nextUrl.searchParams.get('id') || req.nextUrl.searchParams.get('q') || '';
    if (!target.trim()) {
      return NextResponse.json({ error: 'Query param `id` or `q` is required' }, { status: 400 });
    }

    const deletedCount = await UserMemoryRepository.deleteMemory(target, auth.userId);
    return NextResponse.json({
      success: deletedCount > 0,
      deleted_count: deletedCount,
    });
  });
}
