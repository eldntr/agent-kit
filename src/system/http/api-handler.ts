import crypto from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';
import { appConfig } from '../config/env';
import { logger, runWithRequestContext } from '../observability/logger';
import { isRedisConfigured } from '../redis/client';
import { extractTrustedClientIp, resolveRateLimitTier } from './rate-limit';
import { checkDistributedRateLimit } from './redis-rate-limit';

export interface ApiHandlerContext {
  requestId: string;
}

/**
 * Wraps a Next.js App Router handler with:
 * - `X-Request-ID` propagation & `AsyncLocalStorage` logging context
 * - Distributed Redis-backed rate limiting (with bounded in-memory fallback)
 * - Structured server-side error logging & sanitized 500 JSON responses
 */
export async function withApiHandler(
  req: NextRequest,
  handler: (ctx: ApiHandlerContext) => Promise<NextResponse>,
  options?: { skipRateLimit?: boolean }
): Promise<NextResponse> {
  const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
  const pathname = req.nextUrl?.pathname || '/';
  const method = req.method || 'GET';

  return runWithRequestContext({ requestId, method, path: pathname }, async () => {
    try {
      if (!options?.skipRateLimit && isRedisConfigured()) {
        const tier = resolveRateLimitTier(pathname, method);
        const ip = extractTrustedClientIp(req.headers, appConfig.security.trustedProxyHops);
        const decision = await checkDistributedRateLimit(tier, ip);
        if (!decision.allowed) {
          const blocked = NextResponse.json(
            {
              error: 'Too many requests. Please slow down.',
              request_id: requestId,
              retry_after_sec: decision.retryAfterSec,
            },
            { status: 429 }
          );
          blocked.headers.set('X-Request-ID', requestId);
          blocked.headers.set('Retry-After', String(decision.retryAfterSec));
          blocked.headers.set('X-RateLimit-Limit', String(decision.limit));
          blocked.headers.set('X-RateLimit-Remaining', '0');
          blocked.headers.set('X-RateLimit-Reset', String(Math.ceil(decision.resetAtMs / 1000)));
          return blocked;
        }
      }

      const res = await handler({ requestId });
      if (!res.headers.has('X-Request-ID')) {
        res.headers.set('X-Request-ID', requestId);
      }
      return res;
    } catch (err) {
      logger.error('Unhandled API route error', { err });
      const errRes = NextResponse.json(
        {
          error: 'Internal server error',
          request_id: requestId,
        },
        { status: 500 }
      );
      errRes.headers.set('X-Request-ID', requestId);
      return errRes;
    }
  });
}
