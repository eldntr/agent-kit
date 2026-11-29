import { NextResponse } from 'next/server';
import { getAppBranding } from '@/system/config/app-manifest';
import { getDb } from '@/system/db/connection';
import { SANDBOX_ENGINE } from '@/system/sandbox/runner';
import { getSchedulerStatus } from '@/system/automations/cron-scheduler';

export async function GET() {
  const branding = getAppBranding();
  const scheduler = getSchedulerStatus();
  try {
    await getDb();
    return NextResponse.json({
      status: 'healthy',
      app: branding.name,
      service: branding.serviceName,
      mongodb_connected: true,
      sandbox_mode: SANDBOX_ENGINE,
      scheduler,
    });
  } catch (err: any) {
    return NextResponse.json({
      status: 'degraded',
      app: branding.name,
      service: branding.serviceName,
      mongodb_connected: false,
      scheduler,
      error: err?.message || String(err),
    });
  }
}
