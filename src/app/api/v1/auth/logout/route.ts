import { type NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, revokeSessionToken, SESSION_COOKIE_NAME } from '@/server/http/auth';
import { withApiHandler } from '@/server/http/api-handler';

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await revokeSessionToken(token);
    }
    const res = NextResponse.json({
      success: true,
      message: 'Logged out',
    });
    clearSessionCookie(res);
    return res;
  });
}
