import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { isValidCronExpression } from '@/system/automations/cron-scheduler';
import { AutomationRepository } from '@/system/db/automation-repo';
import { AppError, withApiHandler } from '@/system/http/api-handler';
import { parseJsonBody, updateAutomationSchema } from '@/system/http/validation';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { id } = await params;
    const auto = await AutomationRepository.getAutomation(id, auth.userId);

    if (!auto) {
      throw new AppError(404, 'NOT_FOUND', `Otomasi '${id}' tidak ditemukan`);
    }

    return NextResponse.json({
      success: true,
      automation: auto,
    });
  });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withApiHandler(req, async () => {
    const { id } = await params;
    const parsed = await parseJsonBody(req, updateAutomationSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    if (
      typeof body.schedule_cron === 'string' &&
      body.schedule_cron.trim() &&
      !isValidCronExpression(body.schedule_cron.trim())
    ) {
      throw new AppError(
        400,
        'INVALID_CRON',
        'Format cron harus 5 field standar, misal: */15 * * * *'
      );
    }

    const updated = await AutomationRepository.updateAutomation(id, body, auth.userId);
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Otomasi '${id}' tidak ditemukan`);
    }

    return NextResponse.json({
      success: true,
      automation: updated,
      message: 'Otomasi berhasil diperbarui',
    });
  });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { id } = await params;
    const deleted = await AutomationRepository.deleteAutomation(id, auth.userId);
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', `Otomasi '${id}' tidak ditemukan`);
    }

    return NextResponse.json({
      success: true,
      message: `Otomasi '${id}' berhasil dihapus`,
    });
  });
}
