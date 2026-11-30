import { type NextRequest, NextResponse } from 'next/server';
import { getSchedulerStatus } from '@/system/automations/cron-scheduler';
import { getAppBranding } from '@/system/config/app-manifest';
import { getDb } from '@/system/db/connection';
import { withApiHandler } from '@/system/http/api-handler';
import { logger } from '@/system/observability/logger';
import { isRedisConfigured, pingRedis } from '@/system/redis/client';
import { SANDBOX_ENGINE } from '@/system/sandbox/runner';

export async function GET(req: NextRequest) {
  return withApiHandler(
    req,
    async () => {
      const branding = getAppBranding();
      const scheduler = getSchedulerStatus();
      const redisConfigured = isRedisConfigured();

      let mongoOk = false;
      let redisOk: boolean | null = redisConfigured ? false : null;

      try {
        const db = await getDb();
        await db.command({ ping: 1 });
        mongoOk = true;
      } catch (err) {
        logger.error('Healthcheck MongoDB ping failed', { err });
      }

      if (redisConfigured) {
        redisOk = await pingRedis();
        if (redisOk === false) {
          logger.error('Healthcheck Redis ping failed');
        }
      }

      const healthy = mongoOk && (!redisConfigured || redisOk === true);

      return NextResponse.json(
        {
          status: healthy ? 'healthy' : 'degraded',
          app: branding.name,
          service: branding.serviceName,
          mongodb_connected: mongoOk,
          redis_configured: redisConfigured,
          ...(redisConfigured ? { redis_connected: Boolean(redisOk) } : {}),
          sandbox_mode: SANDBOX_ENGINE,
          scheduler,
          ...(healthy ? {} : { error: 'Dependency check failed' }),
        },
        { status: healthy ? 200 : 503 }
      );
    },
    { skipRateLimit: true }
  );
}
