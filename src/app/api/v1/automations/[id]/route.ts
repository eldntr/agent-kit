import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { AutomationRepository } from '@/system/db/automation-repo';
import { isValidCronExpression } from '@/system/automations/cron-scheduler';
import { parseJsonBody, updateAutomationSchema } from '@/system/http/validation';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { id } = await params;
    const auto = await AutomationRepository.getAutomation(id, auth.userId);

    if (!auto) {
      return NextResponse.json({ error: `Otomasi '${id}' tidak ditemukan` }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      automation: auto,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch automation' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const parsed = await parseJsonBody(req, updateAutomationSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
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

    const updated = await AutomationRepository.updateAutomation(id, body, auth.userId);
    if (!updated) {
      return NextResponse.json({ error: `Otomasi '${id}' tidak ditemukan` }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      automation: updated,
      message: 'Otomasi berhasil diperbarui',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update automation' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { id } = await params;
    const deleted = await AutomationRepository.deleteAutomation(id, auth.userId);
    if (!deleted) {
      return NextResponse.json({ error: `Otomasi '${id}' tidak ditemukan` }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: `Otomasi '${id}' berhasil dihapus`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to delete automation' },
      { status: 400 }
    );
  }
}
