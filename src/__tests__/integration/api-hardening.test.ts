import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createRateLimiter,
  RATE_LIMIT_TIERS,
  resolveRateLimitTier,
} from '../../system/http/rate-limit';
import {
  approvalDecisionSchema,
  createApiKeySchema,
  createAutomationSchema,
  createSessionSchema,
  createSkillSchema,
  loginSchema,
  registerSchema,
  saveMemorySchema,
  saveModelSchema,
  validateBody,
} from '../../system/http/validation';

describe('API hardening: rate limiting & Zod request validation', () => {
  it('resolves tiered rate limits per endpoint and enforces 429 cutoff + window reset', () => {
    assert.equal(resolveRateLimitTier('/api/v1/auth/login', 'POST').id, RATE_LIMIT_TIERS.auth.id);
    assert.equal(
      resolveRateLimitTier('/api/v1/chat/stream', 'POST').id,
      RATE_LIMIT_TIERS.execution.id
    );
    assert.equal(
      resolveRateLimitTier('/api/v1/automations/my-bot/trigger', 'POST').id,
      RATE_LIMIT_TIERS.execution.id
    );
    assert.equal(resolveRateLimitTier('/api/v1/sessions', 'GET').id, RATE_LIMIT_TIERS.default.id);

    const limiter = createRateLimiter({ windowMs: 10_000, maxRequests: 2, tier: 'auth' });
    const t0 = 1_000_000;

    const first = limiter.check('auth:127.0.0.1', t0);
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);

    const second = limiter.check('auth:127.0.0.1', t0 + 100);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);

    const blocked = limiter.check('auth:127.0.0.1', t0 + 200);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal(blocked.retryAfterSec, 10);

    // Different key remains isolated
    assert.equal(limiter.check('auth:10.0.0.2', t0 + 200).allowed, true);

    // Window expires cleanly
    const afterWindow = limiter.check('auth:127.0.0.1', t0 + 10_001);
    assert.equal(afterWindow.allowed, true);
    assert.equal(afterWindow.remaining, 1);
  });

  it('validates critical mutation payloads with Zod and rejects malformed inputs', () => {
    assert.equal(validateBody(loginSchema, { username: 'alice', password: 'secret' }).ok, true);
    assert.equal(validateBody(loginSchema, { username: '', password: 'secret' }).ok, false);

    assert.equal(
      validateBody(registerSchema, { username: 'bob', password: 'password123', name: 'Bob' }).ok,
      true
    );
    assert.equal(validateBody(createApiKeySchema, { name: 'CI Token' }).ok, true);
    assert.equal(validateBody(createApiKeySchema, { name: '   ' }).ok, false);

    assert.equal(
      validateBody(approvalDecisionSchema, { approved: true, note: 'Looks safe' }).ok,
      true
    );
    assert.equal(validateBody(approvalDecisionSchema, { approved: 'yes' }).ok, false);

    assert.equal(
      validateBody(createAutomationSchema, {
        name: 'Daily Digest',
        output_mode: 'json',
        temperature: 0.4,
      }).ok,
      true
    );
    assert.equal(validateBody(createAutomationSchema, { name: '', temperature: 9 }).ok, false);

    assert.equal(
      validateBody(createSessionSchema, { title: 'Research', user_id: 'alice' }).ok,
      true
    );
    assert.equal(validateBody(saveMemorySchema, { content: 'Prefer concise output' }).ok, true);
    assert.equal(validateBody(saveMemorySchema, { content: '' }).ok, false);
    assert.equal(validateBody(saveModelSchema, { model_id: 'openai/gpt-4o-mini' }).ok, true);
    assert.equal(
      validateBody(createSkillSchema, { name: 'risk_check', content: '# SOP' }).ok,
      true
    );
    assert.equal(validateBody(createSkillSchema, { name: 'risk_check', content: '' }).ok, false);
  });
});
