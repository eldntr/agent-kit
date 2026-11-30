import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { isValidCronExpression } from '@/server/workers/cron-scheduler';
import { AutomationRepository } from '@/infra/db/automation-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { createAutomationSchema, parseJsonBody } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const automations = await AutomationRepository.listAutomations(auth.userId);
    return NextResponse.json({
      success: true,
      automations,
      count: automations.length,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    try {
      const parsed = await parseJsonBody(req, createAutomationSchema);
      if (!parsed.ok) return parsed.response;

      const body = parsed.data;
      const auth = await resolveRequestAuth(req, body.user_id);
      if (auth.error) {
        return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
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
  });
}
