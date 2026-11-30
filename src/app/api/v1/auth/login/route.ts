import { type NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie } from '@/server/http/auth';
import { UserRepository } from '@/infra/db/auth-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { loginSchema, parseJsonBody } from '@/server/http/validation';

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    try {
      const parsed = await parseJsonBody(req, loginSchema);
      if (!parsed.ok) return parsed.response;

      const { username, password } = parsed.data;
      const user = await UserRepository.login({ username, password });

      const res = NextResponse.json({
        success: true,
        user,
        message: 'Login berhasil',
      });
      attachSessionCookie(res, { userId: user.id, username: user.username });
      return res;
    } catch (err: any) {
      return NextResponse.json(
        { error: err?.message || 'Username atau password salah' },
        { status: 401 }
      );
    }
  });
}
