import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ApiKeysRepository } from '@/system/db/auth-repo';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ keyId: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { keyId } = await context.params;
    const revoked = await ApiKeysRepository.revokeKey(keyId, auth.userId);
    if (!revoked) {
      return NextResponse.json(
        { error: 'API key not found or already revoked' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      revoked: true,
      id: keyId,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to revoke API key' },
      { status: 500 }
    );
  }
}
