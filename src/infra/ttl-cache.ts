import { LRUCache } from 'lru-cache';

export interface TtlCacheOptions {
  ttlMs: number;
  maxEntries?: number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/**
 * Bounded in-memory TTL cache backed by `lru-cache` with explicit timestamp support.
 */
export class TtlCache<V> {
  private readonly store: LRUCache<string, CacheEntry<V>>;
  private readonly ttlMs: number;

  constructor(options: TtlCacheOptions) {
    this.ttlMs = Math.max(1, options.ttlMs);
    const maxEntries = Math.max(1, options.maxEntries ?? 256);
    this.store = new LRUCache<string, CacheEntry<V>>({ max: maxEntries });
  }

  public get(key: string, now: number = Date.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  public set(key: string, value: V, now: number = Date.now()): void {
    this.store.set(key, {
      value,
      expiresAt: now + this.ttlMs,
    });
  }

  public async getOrSet(
    key: string,
    loader: () => Promise<V>,
    now: number = Date.now()
  ): Promise<V> {
    const hit = this.get(key, now);
    if (hit !== undefined) return hit;
    const value = await loader();
    this.set(key, value, Date.now());
    return value;
  }

  public invalidate(key: string): void {
    this.store.delete(key);
  }

  public invalidatePrefix(prefix: string): void {
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  public clear(): void {
    this.store.clear();
  }

  public size(): number {
    return this.store.size;
  }
}
