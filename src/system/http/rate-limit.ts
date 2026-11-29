export interface RateLimitTierConfig {
  readonly id: 'auth' | 'execution' | 'default';
  readonly windowMs: number;
  readonly maxRequests: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  tier: RateLimitTierConfig['id'];
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
}

interface BucketState {
  count: number;
  resetAtMs: number;
}

export const RATE_LIMIT_TIERS: Record<RateLimitTierConfig['id'], RateLimitTierConfig> = {
  auth: {
    id: 'auth',
    windowMs: 60_000,
    maxRequests: 20,
  },
  execution: {
    id: 'execution',
    windowMs: 60_000,
    maxRequests: 60,
  },
  default: {
    id: 'default',
    windowMs: 60_000,
    maxRequests: 240,
  },
};

export function resolveRateLimitTier(pathname: string, method: string): RateLimitTierConfig {
  const upperMethod = method.toUpperCase();
  if (
    upperMethod === 'POST' &&
    (pathname === '/api/v1/auth/login' || pathname === '/api/v1/auth/register')
  ) {
    return RATE_LIMIT_TIERS.auth;
  }

  if (
    upperMethod === 'POST' &&
    (pathname === '/api/v1/chat/stream' ||
      pathname === '/api/v1/models/verify' ||
      (pathname.startsWith('/api/v1/sessions/') && pathname.endsWith('/compact')) ||
      (pathname.startsWith('/api/v1/automations/') && pathname.endsWith('/trigger')))
  ) {
    return RATE_LIMIT_TIERS.execution;
  }

  return RATE_LIMIT_TIERS.default;
}

/**
 * Resolves client IP safely respecting `trustedProxyHops`.
 * When `trustedProxyHops <= 0`, ignores spoofable forwarding headers and returns `'local'`.
 */
export function extractTrustedClientIp(
  headers: Pick<Headers, 'get'>,
  trustedProxyHops = 0
): string {
  if (!Number.isFinite(trustedProxyHops) || trustedProxyHops <= 0) {
    return 'local';
  }

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const idx = Math.max(0, parts.length - Math.trunc(trustedProxyHops));
      if (parts[idx]) return parts[idx];
    }
  }

  const realIp = headers.get('x-real-ip')?.trim();
  return realIp || 'local';
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  tier?: RateLimitTierConfig['id'];
  maxBuckets?: number;
}) {
  const buckets = new Map<string, BucketState>();
  const tier = options.tier ?? 'default';
  const maxBuckets = Math.max(1, options.maxBuckets ?? 5000);

  function evictIfNeeded(nowMs: number): void {
    if (buckets.size < maxBuckets) return;
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        buckets.delete(key);
      }
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  function check(key: string, nowMs = Date.now()): RateLimitDecision {
    const existing = buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      if (existing) buckets.delete(key);
      evictIfNeeded(nowMs);
      const resetAtMs = nowMs + options.windowMs;
      buckets.set(key, { count: 1, resetAtMs });
      return {
        allowed: true,
        tier,
        limit: options.maxRequests,
        remaining: Math.max(0, options.maxRequests - 1),
        resetAtMs,
        retryAfterSec: 0,
      };
    }

    // Refresh insertion order for LRU eviction accuracy
    buckets.delete(key);
    buckets.set(key, existing);

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
      return {
        allowed: false,
        tier,
        limit: options.maxRequests,
        remaining: 0,
        resetAtMs: existing.resetAtMs,
        retryAfterSec,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      tier,
      limit: options.maxRequests,
      remaining: Math.max(0, options.maxRequests - existing.count),
      resetAtMs: existing.resetAtMs,
      retryAfterSec: 0,
    };
  }

  function size(): number {
    return buckets.size;
  }

  function reset(): void {
    buckets.clear();
  }

  return { check, size, reset };
}
