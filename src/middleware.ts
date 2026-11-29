import { type NextRequest, NextResponse } from 'next/server';
import {
  createRateLimiter,
  RATE_LIMIT_TIERS,
  resolveRateLimitTier,
} from './system/http/rate-limit';

const limiters = {
  auth: createRateLimiter({
    windowMs: RATE_LIMIT_TIERS.auth.windowMs,
    maxRequests: RATE_LIMIT_TIERS.auth.maxRequests,
    tier: 'auth',
  }),
  execution: createRateLimiter({
    windowMs: RATE_LIMIT_TIERS.execution.windowMs,
    maxRequests: RATE_LIMIT_TIERS.execution.maxRequests,
    tier: 'execution',
  }),
  default: createRateLimiter({
    windowMs: RATE_LIMIT_TIERS.default.windowMs,
    maxRequests: RATE_LIMIT_TIERS.default.maxRequests,
    tier: 'default',
  }),
};

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || 'local';
}

function getAllowedCorsOrigin(req: NextRequest): string | null {
  const origin = req.headers.get('origin')?.trim();
  if (!origin) return null;

  if (origin === req.nextUrl.origin) {
    return origin;
  }

  const rawAllowed = process.env.CORS_ALLOWED_ORIGINS || '';
  const allowedList = rawAllowed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (allowedList.includes('*')) return origin;
  if (allowedList.includes(origin)) return origin;
  return null;
}

function applySecurityAndTraceHeaders(
  res: NextResponse,
  requestId: string,
  allowedOrigin: string | null
): void {
  res.headers.set('X-Request-ID', requestId);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.headers.set('X-DNS-Prefetch-Control', 'off');

  if (allowedOrigin) {
    res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
    res.headers.set('Access-Control-Allow-Credentials', 'true');
    res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-User-ID, X-API-Key, X-Request-ID'
    );
    res.headers.set('Vary', 'Origin');
  }
}

export function middleware(req: NextRequest) {
  const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
  const allowedOrigin = getAllowedCorsOrigin(req);

  if (req.method === 'OPTIONS') {
    const preflight = new NextResponse(null, { status: 204 });
    applySecurityAndTraceHeaders(preflight, requestId, allowedOrigin);
    return preflight;
  }

  const tier = resolveRateLimitTier(req.nextUrl.pathname, req.method);
  const ip = getClientIp(req);
  const decision = limiters[tier.id].check(`${tier.id}:${ip}`);

  if (!decision.allowed) {
    const blocked = NextResponse.json(
      {
        error: 'Too many requests. Please slow down.',
        request_id: requestId,
        retry_after_sec: decision.retryAfterSec,
      },
      { status: 429 }
    );
    blocked.headers.set('Retry-After', String(decision.retryAfterSec));
    blocked.headers.set('X-RateLimit-Limit', String(decision.limit));
    blocked.headers.set('X-RateLimit-Remaining', '0');
    blocked.headers.set('X-RateLimit-Reset', String(Math.ceil(decision.resetAtMs / 1000)));
    applySecurityAndTraceHeaders(blocked, requestId, allowedOrigin);
    return blocked;
  }

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-request-id', requestId);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set('X-RateLimit-Limit', String(decision.limit));
  response.headers.set('X-RateLimit-Remaining', String(decision.remaining));
  response.headers.set('X-RateLimit-Reset', String(Math.ceil(decision.resetAtMs / 1000)));
  applySecurityAndTraceHeaders(response, requestId, allowedOrigin);
  return response;
}

export const config = {
  matcher: ['/api/v1/:path*'],
};
