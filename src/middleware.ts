import { type NextRequest, NextResponse } from 'next/server';
import {
  createRateLimiter,
  extractTrustedClientIp,
  RATE_LIMIT_TIERS,
  resolveRateLimitTier,
} from './server/http/rate-limit';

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

interface CorsDecision {
  origin: string;
  allowCredentials: boolean;
}

function getTrustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return 0;
  return Number.parseInt(raw, 10);
}

function getAllowedCorsPolicy(req: NextRequest): CorsDecision | null {
  const origin = req.headers.get('origin')?.trim();
  if (!origin) return null;

  if (origin === req.nextUrl.origin) {
    return { origin, allowCredentials: true };
  }

  const rawAllowed = process.env.CORS_ALLOWED_ORIGINS || '';
  const allowedList = rawAllowed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (allowedList.includes(origin)) {
    return { origin, allowCredentials: true };
  }
  if (allowedList.includes('*')) {
    return { origin: '*', allowCredentials: false };
  }
  return null;
}

function buildContentSecurityPolicy(): string {
  const scriptSrc =
    process.env.NODE_ENV === 'production'
      ? "script-src 'self' 'unsafe-inline'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
  ].join('; ');
}

function applySecurityAndTraceHeaders(
  req: NextRequest,
  res: NextResponse,
  requestId: string,
  cors: CorsDecision | null
): void {
  res.headers.set('X-Request-ID', requestId);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.headers.set('X-DNS-Prefetch-Control', 'off');
  res.headers.set('Content-Security-Policy', buildContentSecurityPolicy());

  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol;
  if (process.env.NODE_ENV === 'production' && proto.startsWith('https')) {
    res.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (cors) {
    res.headers.set('Access-Control-Allow-Origin', cors.origin);
    if (cors.allowCredentials) {
      res.headers.set('Access-Control-Allow-Credentials', 'true');
      res.headers.set('Vary', 'Origin');
    }
    res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-User-ID, X-API-Key, X-Request-ID'
    );
  }
}

export function middleware(req: NextRequest) {
  const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
  const cors = getAllowedCorsPolicy(req);
  const isApiRoute = req.nextUrl.pathname.startsWith('/api/v1');

  if (isApiRoute && req.method === 'OPTIONS') {
    const preflight = new NextResponse(null, { status: 204 });
    applySecurityAndTraceHeaders(req, preflight, requestId, cors);
    return preflight;
  }

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-request-id', requestId);

  if (!isApiRoute) {
    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    applySecurityAndTraceHeaders(req, response, requestId, null);
    return response;
  }

  const tier = resolveRateLimitTier(req.nextUrl.pathname, req.method);
  const ip = extractTrustedClientIp(req.headers, getTrustedProxyHops());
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
    applySecurityAndTraceHeaders(req, blocked, requestId, cors);
    return blocked;
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set('X-RateLimit-Limit', String(decision.limit));
  response.headers.set('X-RateLimit-Remaining', String(decision.remaining));
  response.headers.set('X-RateLimit-Reset', String(Math.ceil(decision.resetAtMs / 1000)));
  applySecurityAndTraceHeaders(req, response, requestId, cors);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
