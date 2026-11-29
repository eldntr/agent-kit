import Redis from 'ioredis';
import { appConfig } from '../config/env';

declare global {
  // eslint-disable-next-line no-var
  var _agentKitRedisClient: Redis | null | undefined;
  // eslint-disable-next-line no-var
  var _agentKitRedisSubscribers: Set<Redis> | undefined;
}

function getSubscriberSet(): Set<Redis> {
  if (!global._agentKitRedisSubscribers) {
    global._agentKitRedisSubscribers = new Set<Redis>();
  }
  return global._agentKitRedisSubscribers;
}

/**
 * Returns true if `REDIS_URL` is configured.
 */
export function isRedisConfigured(urlOverride?: string): boolean {
  const url = urlOverride ?? appConfig.redis.url;
  return Boolean(url && url.trim().length > 0);
}

/**
 * Prefixes a Redis key consistently using `REDIS_KEY_PREFIX`.
 */
export function redisKey(...parts: string[]): string {
  const prefix = appConfig.redis.keyPrefix || 'agent_kit:';
  const normalizedPrefix = prefix.endsWith(':') ? prefix : `${prefix}:`;
  return `${normalizedPrefix}${parts.join(':')}`;
}

/**
 * Returns the lazy singleton `ioredis` client when `REDIS_URL` is configured, or `null`.
 */
export function getRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;

  if (global._agentKitRedisClient) {
    return global._agentKitRedisClient;
  }

  const client = new Redis(appConfig.redis.url, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    lazyConnect: true,
    connectTimeout: 3000,
    retryStrategy: (times) => Math.min(times * 200, 3000),
  });

  // Prevent unhandled 'error' events from crashing Node.js when Redis is unavailable
  client.on('error', () => {});

  global._agentKitRedisClient = client;
  return client;
}

/**
 * Creates a dedicated Pub/Sub subscriber `ioredis` connection tracked for graceful shutdown.
 */
export function createRedisSubscriber(): Redis | null {
  const base = getRedisClient();
  if (!base) return null;

  const sub = base.duplicate({
    maxRetriesPerRequest: null,
    enableOfflineQueue: true,
    lazyConnect: true,
  });
  sub.on('error', () => {});
  getSubscriberSet().add(sub);
  return sub;
}

/**
 * Checks live Redis reachability. Returns `null` if Redis is not configured.
 */
export async function pingRedis(): Promise<boolean | null> {
  const client = getRedisClient();
  if (!client) return null;

  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  }
}

/**
 * Closes all shared Redis connections cleanly during graceful shutdown or test teardown.
 */
export async function closeRedisClients(): Promise<void> {
  const subs = getSubscriberSet();
  const closing: Array<Promise<unknown>> = [];

  for (const sub of subs) {
    closing.push(sub.quit().catch(() => sub.disconnect()));
  }
  subs.clear();

  if (global._agentKitRedisClient) {
    const client = global._agentKitRedisClient;
    global._agentKitRedisClient = null;
    closing.push(client.quit().catch(() => client.disconnect()));
  }

  await Promise.allSettled(closing);
}
