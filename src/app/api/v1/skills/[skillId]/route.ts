import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { SkillsRepository } from '@/infra/db/catalog-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, updateSkillSchema } from '@/server/http/validation';

export async function PUT(req: NextRequest, context: { params: Promise<{ skillId: string }> }) {
  return withApiHandler(req, async () => {
    const { skillId } = await context.params;
    const parsed = await parseJsonBody(req, updateSkillSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const updated = await SkillsRepository.updateSkill(skillId, payload, auth.userId);
    if (!updated) {
      return NextResponse.json(
        { detail: 'Skill not found or cannot be edited by this user' },
        { status: 404 }
      );
    }
    return NextResponse.json(updated);
  });
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ skillId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { skillId } = await context.params;
    const deleted = await SkillsRepository.deleteSkill(skillId, auth.userId);
    if (!deleted) {
      return NextResponse.json({ detail: 'Skill not found or cannot be deleted' }, { status: 404 });
    }
    return NextResponse.json({ status: 'success', message: 'Skill deleted' });
  });
}
