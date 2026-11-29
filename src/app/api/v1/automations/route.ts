import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { AutomationRepository } from '@/system/db/automation-repo';
import { isValidCronExpression } from '@/system/automations/cron-scheduler';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const automations = await AutomationRepository.listAutomations(auth.userId);
    return NextResponse.json({
      success: true,
      automations,
      count: automations.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to list automations' },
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

    if (!body.name || !body.name.trim()) {
      return NextResponse.json(
        { error: 'Nama otomasi wajib diisi' },
        { status: 400 }
      );
    }

    if (
      typeof body.schedule_cron === 'string' &&
      body.schedule_cron.trim() &&
      !isValidCronExpression(body.schedule_cron.trim())
    ) {
      return NextResponse.json(
        { error: 'Format cron harus 5 field standar, misal: */15 * * * *' },
        { status: 400 }
      );
    }

    const record = await AutomationRepository.createAutomation(body, auth.userId);
    return NextResponse.json({
      success: true,
      automation: record,
      message: 'Otomasi berhasil dibuat',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to create automation' },
      { status: 400 }
    );
  }
}
