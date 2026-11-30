import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { AutomationRepository, AutomationRunsRepository } from '@/infra/db/automation-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';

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

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '25');
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 25;

    const runs = await AutomationRunsRepository.listRuns(auto.id, auth.userId, limit);

    return NextResponse.json({
      success: true,
      automation_id: auto.id,
      automation_slug: auto.slug,
      runs,
      count: runs.length,
    });
  });
}
