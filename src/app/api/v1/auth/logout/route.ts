import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/system/auth';

export async function POST() {
  const res = NextResponse.json({
    success: true,
    message: 'Logged out',
  });
  clearSessionCookie(res);
  return res;
}
