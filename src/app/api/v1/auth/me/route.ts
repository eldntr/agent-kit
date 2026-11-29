import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { UserRepository } from '@/system/db/auth-repo';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const user = await UserRepository.getUser(auth.userId);
    if (!user) {
      return NextResponse.json(
        { error: 'User tidak ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      user,
      authenticated: auth.authenticated,
      auth_method: auth.authMethod,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Gagal mengambil data user' },
      { status: 500 }
    );
  }
}
