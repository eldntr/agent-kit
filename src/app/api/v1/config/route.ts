import { type NextRequest, NextResponse } from 'next/server';
import { getAppBranding } from '@/infra/config/app-manifest';
import { withApiHandler } from '@/server/http/api-handler';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    return NextResponse.json({
      app: getAppBranding(),
    });
  });
}
