import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ModelRepository } from '@/system/db/catalog-repo';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ modelId: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { modelId } = await context.params;
    const decoded = decodeURIComponent(modelId);
    const deleted = await ModelRepository.deleteModel(decoded, auth.userId);

    if (!deleted) {
      return NextResponse.json(
        { error: 'Custom model not found or cannot delete system model' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Deleted model '${decoded}'`,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to delete model';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
