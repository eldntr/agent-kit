import { type NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, revokeSessionToken, SESSION_COOKIE_NAME } from '@/system/auth';

export async function POST(req: NextRequest) {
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
}
