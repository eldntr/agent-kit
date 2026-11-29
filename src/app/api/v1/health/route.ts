import { NextResponse } from 'next/server';
import { getSchedulerStatus } from '@/system/automations/cron-scheduler';
import { getAppBranding } from '@/system/config/app-manifest';
import { getDb } from '@/system/db/connection';
import { SANDBOX_ENGINE } from '@/system/sandbox/runner';

export async function GET() {
  const branding = getAppBranding();
  const scheduler = getSchedulerStatus();
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return NextResponse.json({
      status: 'healthy',
      app: branding.name,
      service: branding.serviceName,
      mongodb_connected: true,
      sandbox_mode: SANDBOX_ENGINE,
      scheduler,
    });
  } catch (err) {
    console.error('[Healthcheck] Dependency check failed:', err);
    return NextResponse.json(
      {
        status: 'degraded',
        app: branding.name,
        service: branding.serviceName,
        mongodb_connected: false,
        scheduler,
        error: 'Dependency check failed',
      },
      { status: 503 }
    );
  }
}
