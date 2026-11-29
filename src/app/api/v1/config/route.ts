import { NextResponse } from 'next/server';
import { getAppBranding } from '@/system/config/app-manifest';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    app: getAppBranding(),
  });
}
