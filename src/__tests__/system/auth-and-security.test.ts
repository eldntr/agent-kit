import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
} from '../../system/auth';
import { generateRawApiKey, hashApiKey } from '../../system/db/auth-repo';

describe('auth signing and API key security', () => {
  it('signs and verifies HMAC-SHA256 session tokens with expiry & tamper rejection', () => {
    assert.equal(SESSION_COOKIE_NAME, 'agent_kit_session');

    const secret = 'unit-test-hmac-secret-key';
    const nowMs = 1_700_000_000_000;
    const token = signSessionToken(
      { userId: 'usr_123', username: 'Alice_Trader' },
      secret,
      3600,
      nowMs
    );

    const valid = verifySessionToken(token, secret, nowMs + 10_000);
    assert.ok(valid);
    assert.equal(valid.userId, 'usr_123');
    assert.equal(valid.username, 'alice_trader');

    // Wrong secret rejected
    assert.equal(verifySessionToken(token, 'wrong-secret', nowMs + 10_000), null);

    // Tampered payload rejected
    const [payloadB64, sig] = token.split('.');
    assert.equal(
      verifySessionToken(`${payloadB64}x.${sig}`, secret, nowMs + 10_000),
      null
    );

    // Expired token rejected
    assert.equal(verifySessionToken(token, secret, nowMs + 3600 * 1000), null);

    // Malformed token rejected
    assert.equal(verifySessionToken('invalid-token', secret, nowMs), null);
    assert.equal(verifySessionToken(undefined, secret, nowMs), null);
  });

  it('generates prefixed ak_ API keys with deterministic SHA-256 hashes', () => {
    const first = generateRawApiKey();
    const second = generateRawApiKey();

    assert.ok(first.rawKey.startsWith('ak_'));
    assert.ok(first.rawKey.length >= 40);
    assert.equal(first.prefix, first.rawKey.slice(0, 10));
    assert.equal(first.keyHash, hashApiKey(first.rawKey));
    assert.equal(first.keyHash, hashApiKey(`  ${first.rawKey}  `));
    assert.notEqual(first.rawKey, second.rawKey);
    assert.notEqual(first.keyHash, second.keyHash);
  });
});
