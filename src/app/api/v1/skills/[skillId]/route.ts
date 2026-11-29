import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { SkillsRepository } from '@/system/db/catalog-repo';
import { parseJsonBody, updateSkillSchema } from '@/system/http/validation';

export async function PUT(req: NextRequest, context: { params: Promise<{ skillId: string }> }) {
  try {
    const { skillId } = await context.params;
    const parsed = await parseJsonBody(req, updateSkillSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const updated = await SkillsRepository.updateSkill(skillId, payload, auth.userId);
    if (!updated) {
      return NextResponse.json(
        { detail: 'Skill not found or cannot be edited by this user' },
        { status: 404 }
      );
    }
    return NextResponse.json(updated);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to update skill' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ skillId: string }> }) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { skillId } = await context.params;
    const deleted = await SkillsRepository.deleteSkill(skillId, auth.userId);
    if (!deleted) {
      return NextResponse.json({ detail: 'Skill not found or cannot be deleted' }, { status: 404 });
    }
    return NextResponse.json({ status: 'success', message: 'Skill deleted' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to delete skill' }, { status: 500 });
  }
}
