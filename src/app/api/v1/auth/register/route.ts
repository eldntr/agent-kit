import { type NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie } from '@/server/http/auth';
import { UserRepository } from '@/infra/db/auth-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, registerSchema } from '@/server/http/validation';

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    try {
      const parsed = await parseJsonBody(req, registerSchema);
      if (!parsed.ok) return parsed.response;

      const { username, password, name, email } = parsed.data;
      const user = await UserRepository.register({ username, password, name, email });

      const res = NextResponse.json({
        success: true,
        user,
        message: 'Registrasi berhasil',
      });
      attachSessionCookie(res, { userId: user.id, username: user.username });
      return res;
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Gagal registrasi user' }, { status: 400 });
    }
  });
}
