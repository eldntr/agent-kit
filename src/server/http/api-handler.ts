import crypto from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';
import { appConfig } from '../../infra/config/env';
import { logger, runWithRequestContext } from '../../infra/observability/logger';
import { isRedisConfigured } from '../../infra/redis/client';
import { checkDistributedRateLimit } from '../../infra/redis/redis-rate-limit';
import { extractTrustedClientIp, resolveRateLimitTier } from './rate-limit';

export interface ApiHandlerContext {
  requestId: string;
}

export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly publicMessage: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, publicMessage: string, details?: unknown) {
    super(publicMessage);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.publicMessage = publicMessage;
    this.details = details;
  }
}

/**
 * Wraps a Next.js App Router handler with:
 * - `X-Request-ID` propagation & `AsyncLocalStorage` logging context
 * - Distributed Redis-backed rate limiting (with bounded in-memory fallback)
 * - Structured `AppError` handling & sanitized 500 JSON responses
 */
export async function withApiHandler(
  req: NextRequest,
  handler: (ctx: ApiHandlerContext) => Promise<NextResponse | Response>,
  options?: { skipRateLimit?: boolean }
): Promise<NextResponse | Response> {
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
              code: 'RATE_LIMITED',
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
      if (err instanceof AppError) {
        const appErrRes = NextResponse.json(
          {
            error: err.publicMessage,
            code: err.code,
            request_id: requestId,
            ...(err.details !== undefined ? { details: err.details } : {}),
          },
          { status: err.status }
        );
        appErrRes.headers.set('X-Request-ID', requestId);
        return appErrRes;
      }

      logger.error('Unhandled API route error', { err });
      const errRes = NextResponse.json(
        {
          error: 'Internal server error',
          code: 'INTERNAL_ERROR',
          request_id: requestId,
        },
        { status: 500 }
      );
      errRes.headers.set('X-Request-ID', requestId);
      return errRes;
    }
  });
}
