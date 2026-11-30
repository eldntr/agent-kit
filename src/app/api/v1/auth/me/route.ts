import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { UserRepository } from '@/infra/db/auth-repo';
import { withApiHandler } from '@/server/http/api-handler';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const user = await UserRepository.getUser(auth.userId);
    if (!user) {
      return NextResponse.json({ error: 'User tidak ditemukan' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      user,
      authenticated: auth.authenticated,
      auth_method: auth.authMethod,
    });
  });
}
