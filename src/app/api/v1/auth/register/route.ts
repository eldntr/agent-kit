import { NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie } from '@/system/auth';
import { UserRepository } from '@/system/db/auth-repo';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { username, password, name, email } = body;

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username dan password wajib diisi' },
        { status: 400 }
      );
    }

    const user = await UserRepository.register({
      username,
      password,
      name,
      email,
    });

    const res = NextResponse.json({
      success: true,
      user,
      message: 'Registrasi berhasil',
    });
    attachSessionCookie(res, { userId: user.id, username: user.username });
    return res;
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Gagal registrasi user' },
      { status: 400 }
    );
  }
}
