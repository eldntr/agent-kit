import {
  createRateLimiter,
  RATE_LIMIT_TIERS,
  type RateLimitDecision,
  type RateLimitTierConfig,
} from '../../server/http/rate-limit';
import { getRedisClient, redisKey } from './client';

const fallbackLimiters: Record<RateLimitTierConfig['id'], ReturnType<typeof createRateLimiter>> = {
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

const LUA_FIXED_WINDOW = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

/**
 * Evaluates rate limit atomically via Redis when `REDIS_URL` is configured,
 * falling back seamlessly to the bounded in-memory LRU rate limiter otherwise.
 */
export async function checkDistributedRateLimit(
  tier: RateLimitTierConfig,
  subjectKey: string
): Promise<RateLimitDecision> {
  const namespacedKey = `${tier.id}:${subjectKey}`;
  const redis = getRedisClient();

  if (redis) {
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      const key = redisKey('rl', namespacedKey);
      const raw = (await redis.eval(LUA_FIXED_WINDOW, 1, key, String(tier.windowMs))) as [
        number | string,
        number | string,
      ];
      const count = Number(raw?.[0] ?? 1);
      const ttlMs = Math.max(1000, Number(raw?.[1] ?? tier.windowMs));
      const nowMs = Date.now();
      const resetAtMs = nowMs + ttlMs;
      const allowed = count <= tier.maxRequests;

      return {
        allowed,
        tier: tier.id,
        limit: tier.maxRequests,
        remaining: Math.max(0, tier.maxRequests - count),
        resetAtMs,
        retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000)),
      };
    } catch {
      // Fall back to bounded local limiter if Redis is temporarily unavailable
    }
  }

  return fallbackLimiters[tier.id].check(namespacedKey);
}
