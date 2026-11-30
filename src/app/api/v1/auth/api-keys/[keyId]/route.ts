import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { ApiKeysRepository } from '@/infra/db/auth-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';

export async function DELETE(req: NextRequest, context: { params: Promise<{ keyId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { keyId } = await context.params;
    const revoked = await ApiKeysRepository.revokeKey(keyId, auth.userId);
    if (!revoked) {
      throw new AppError(404, 'NOT_FOUND', 'API key not found or already revoked');
    }

    return NextResponse.json({
      success: true,
      revoked: true,
      id: keyId,
    });
  });
}
