import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NextRequest } from 'next/server';
import { middleware } from '../../middleware';
import { createRateLimiter, extractTrustedClientIp } from '../../system/http/rate-limit';
import { decryptRecord, encryptRecord, maskHeaders } from '../../system/security/crypto';
import { assertSafeOutboundUrl, isPrivateOrReservedIp } from '../../system/security/ssrf';

describe('Security: SSRF guard, header encryption, middleware CORS/CSP & LRU rate limit', () => {
  it('blocks loopback, RFC1918, CGNAT, metadata & IPv6 internal ranges while allowing public DNS', async () => {
    for (const ip of [
      '127.0.0.1',
      '10.20.30.40',
      '172.16.0.1',
      '192.168.1.50',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ]) {
      assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
    }

    assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
    assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);

    for (const badUrl of [
      'ftp://example.com/file',
      'http://user:pass@example.com/hook',
      'http://localhost:8080/admin',
      'http://127.0.0.1:3000/api/v1/health',
      'http://169.254.169.254/latest/meta-data/',
      'http://service.internal/secret',
    ]) {
      await assert.rejects(() => assertSafeOutboundUrl(badUrl, { allowPrivate: false }));
    }

    // DNS resolving to private IP must be rejected (DNS rebinding / internal alias protection)
    await assert.rejects(() =>
      assertSafeOutboundUrl('https://evil.example.com/webhook', {
        allowPrivate: false,
        dnsLookup: async () => [{ address: '10.0.0.5', family: 4 }],
      })
    );

    // Public DNS passes cleanly
    const ok = await assertSafeOutboundUrl('https://hooks.example.com/events', {
      allowPrivate: false,
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(ok.hostname, 'hooks.example.com');
  });

  it('encrypts/decrypts MCP headers with AES-256-GCM, rejects tampering, and masks values', () => {
    const secret = 'test-encryption-secret-32-chars!!';
    const rawHeaders = {
      Authorization: 'Bearer sk-super-secret',
      'X-Api-Key': 'key-123',
    };

    const encrypted = encryptRecord(rawHeaders, secret);
    assert.ok(encrypted.startsWith('enc:v1:'));
    assert.equal(encrypted.includes('sk-super-secret'), false);

    const decrypted = decryptRecord(encrypted, secret);
    assert.deepEqual(decrypted, rawHeaders);

    // Wrong key or tampered ciphertext fails
    assert.throws(() => decryptRecord(encrypted, 'wrong-secret'));
    const tampered = `${encrypted.slice(0, -4)}AAAA`;
    assert.throws(() => decryptRecord(tampered, secret));

    // Legacy plaintext objects still decrypt cleanly for backward compatibility
    assert.deepEqual(decryptRecord({ Authorization: 'Bearer legacy' }, secret), {
      Authorization: 'Bearer legacy',
    });

    assert.deepEqual(maskHeaders(rawHeaders), {
      Authorization: '••••••••',
      'X-Api-Key': '••••••••',
    });
    assert.deepEqual(maskHeaders(encrypted), { _encrypted: '••••••••' });
  });

  it('enforces safe CORS, CSP headers, proxy IP trust, and LRU hard-cap eviction in middleware', () => {
    const origCors = process.env.CORS_ALLOWED_ORIGINS;
    const origHops = process.env.TRUSTED_PROXY_HOPS;

    try {
      // Wildcard CORS must never emit Allow-Credentials: true
      process.env.CORS_ALLOWED_ORIGINS = '*';
      process.env.TRUSTED_PROXY_HOPS = '0';

      const wildcardReq = new NextRequest('http://localhost:3000/api/v1/sessions', {
        method: 'GET',
        headers: { origin: 'https://third-party.example' },
      });
      const wildcardRes = middleware(wildcardReq);
      assert.equal(wildcardRes.headers.get('Access-Control-Allow-Origin'), '*');
      assert.equal(wildcardRes.headers.get('Access-Control-Allow-Credentials'), null);
      assert.ok(wildcardRes.headers.get('Content-Security-Policy')?.includes("object-src 'none'"));
      assert.ok(wildcardRes.headers.get('X-Request-ID'));

      // Explicit allowed origin gets Allow-Credentials: true
      process.env.CORS_ALLOWED_ORIGINS = 'https://app.example.com';
      const allowedReq = new NextRequest('http://localhost:3000/api/v1/sessions', {
        method: 'GET',
        headers: { origin: 'https://app.example.com' },
      });
      const allowedRes = middleware(allowedReq);
      assert.equal(
        allowedRes.headers.get('Access-Control-Allow-Origin'),
        'https://app.example.com'
      );
      assert.equal(allowedRes.headers.get('Access-Control-Allow-Credentials'), 'true');

      // Trusted proxy hop extraction prevents client X-Forwarded-For spoofing
      const spoofedHeaders = new Headers({
        'x-forwarded-for': '1.2.3.4, 198.51.100.20, 203.0.113.9',
      });
      assert.equal(extractTrustedClientIp(spoofedHeaders, 0), 'local');
      assert.equal(extractTrustedClientIp(spoofedHeaders, 1), '203.0.113.9');
      assert.equal(extractTrustedClientIp(spoofedHeaders, 2), '198.51.100.20');

      // LRU eviction strictly bounds bucket count under flood of distinct IPs
      const boundedLimiter = createRateLimiter({
        windowMs: 60_000,
        maxRequests: 10,
        maxBuckets: 50,
      });
      const now = 1_700_000_000_000;
      for (let i = 0; i < 250; i += 1) {
        boundedLimiter.check(`ip-${i}`, now);
      }
      assert.ok(boundedLimiter.size() <= 50);
    } finally {
      if (origCors === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
      else process.env.CORS_ALLOWED_ORIGINS = origCors;
      if (origHops === undefined) delete process.env.TRUSTED_PROXY_HOPS;
      else process.env.TRUSTED_PROXY_HOPS = origHops;
    }
  });
});
