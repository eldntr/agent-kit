import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { AutomationRepository } from '@/system/db/automation-repo';
import { AutomationRunsRepository } from '@/system/db/automation-repo';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { id } = await params;
    const auto = await AutomationRepository.getAutomation(id, auth.userId);
    if (!auto) {
      return NextResponse.json(
        { error: `Otomasi '${id}' tidak ditemukan` },
        { status: 404 }
      );
    }

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '25');
    const limit = Number.isFinite(rawLimit) ? rawLimit : 25;

    const runs = await AutomationRunsRepository.listRuns(
      auto.id,
      auth.userId,
      limit
    );

    return NextResponse.json({
      success: true,
      automation_id: auto.id,
      automation_slug: auto.slug,
      runs,
      count: runs.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to list automation runs' },
      { status: 500 }
    );
  }
}
