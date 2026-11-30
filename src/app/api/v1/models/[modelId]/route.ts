import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ModelRepository } from '@/system/db/catalog-repo';
import { AppError, withApiHandler } from '@/system/http/api-handler';

export async function DELETE(req: NextRequest, context: { params: Promise<{ modelId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { modelId } = await context.params;
    const decoded = decodeURIComponent(modelId);
    const deleted = await ModelRepository.deleteModel(decoded, auth.userId);

    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', 'Custom model not found or cannot delete system model');
    }

    return NextResponse.json({
      success: true,
      message: `Deleted model '${decoded}'`,
    });
  });
}
