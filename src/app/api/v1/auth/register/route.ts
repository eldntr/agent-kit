import { type NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie } from '@/system/auth';
import { UserRepository } from '@/system/db/auth-repo';
import { withApiHandler } from '@/system/http/api-handler';
import { parseJsonBody, registerSchema } from '@/system/http/validation';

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
