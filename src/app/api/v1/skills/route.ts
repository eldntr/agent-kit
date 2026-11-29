import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { SkillsRepository } from '@/system/db/catalog-repo';
import { createSkillSchema, parseJsonBody } from '@/system/http/validation';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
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
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to list skills' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, createSkillSchema);
    if (!parsed.ok) return parsed.response;

    const payload = parsed.data;
    const auth = await resolveRequestAuth(req, payload.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const record = await SkillsRepository.createSkill(payload, auth.userId);
    return NextResponse.json(record);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to create skill' }, { status: 500 });
  }
}
