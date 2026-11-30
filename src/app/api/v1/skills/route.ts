import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { SkillsRepository } from '@/infra/db/catalog-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { createSkillSchema, parseJsonBody } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const items = await SkillsRepository.listSkills(auth.userId);
    const hubSkills = items.filter((s) => s.is_system || s.is_public);
    const mySkills = items.filter((s) => s.user_id === auth.userId && !s.is_system);

    return NextResponse.json({
      skills: items,
      hub_skills: hubSkills,
      my_skills: mySkills,
      total: items.length,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, createSkillSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const record = await SkillsRepository.createSkill(payload, auth.userId);
    return NextResponse.json(record);
  });
}
