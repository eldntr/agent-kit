import { type NextRequest, NextResponse } from 'next/server';
import { getAppBranding } from '@/system/config/app-manifest';
import { withApiHandler } from '@/system/http/api-handler';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    return NextResponse.json({
      app: getAppBranding(),
    });
  });
}
