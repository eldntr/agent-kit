import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TtlCache } from '../../system/cache/ttl-cache';

describe('TtlCache', () => {
  it('returns cached values before TTL and expires after TTL', async () => {
    const cache = new TtlCache<string>({ ttlMs: 100, maxEntries: 10 });
    cache.set('k1', 'v1', 1000);
    assert.equal(cache.get('k1', 1050), 'v1');
    assert.equal(cache.get('k1', 1100), undefined);
    assert.equal(cache.size(), 0);
  });

  it('evicts oldest entry when exceeding maxEntries', () => {
    const cache = new TtlCache<number>({ ttlMs: 1000, maxEntries: 2 });
    cache.set('a', 1, 100);
    cache.set('b', 2, 100);
    cache.set('c', 3, 100);
    assert.equal(cache.get('a', 150), undefined);
    assert.equal(cache.get('b', 150), 2);
    assert.equal(cache.get('c', 150), 3);
  });

  it('supports getOrSet and invalidatePrefix', async () => {
    const cache = new TtlCache<string>({ ttlMs: 5000 });
    let loads = 0;
    const first = await cache.getOrSet('u:alice', async () => {
      loads += 1;
      return 'skills-alice';
    });
    const second = await cache.getOrSet('u:alice', async () => {
      loads += 1;
      return 'should-not-load';
    });
    assert.equal(first, 'skills-alice');
    assert.equal(second, 'skills-alice');
    assert.equal(loads, 1);

    cache.set('other', 'ok');
    cache.invalidatePrefix('u:');
    assert.equal(cache.get('u:alice'), undefined);
    assert.equal(cache.get('other'), 'ok');
  });
});
