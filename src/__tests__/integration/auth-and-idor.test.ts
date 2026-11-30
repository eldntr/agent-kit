import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { NextRequest } from 'next/server';
import { isToolAllowed } from '../../agent/orchestrator/orchestrator';
import { hasApiKeyScope, resolveRequestAuth, signSessionToken } from '../../server/http/auth';
import { appConfig, loadConfig } from '../../infra/config/env';
import { closeDb } from '../../infra/db/connection';
import {
  chatStreamSchema,
  isSafeIdentifier,
  sanitizeFilename,
  validateBody,
} from '../../server/http/validation';
import { closeRedisClients } from '../../infra/redis/client';

describe('Security: Auth enforcement, API key scopes, production config & input sanitization', () => {
  after(async () => {
    await Promise.allSettled([closeDb(), closeRedisClients()]);
  });

  it('enforces fail-fast AUTH_SECRET in production runtime while allowing build phase', () => {
    assert.throws(
      () =>
        loadConfig({
          NODE_ENV: 'production',
          AUTH_SECRET: 'too-short',
        }),
      /AUTH_SECRET must be set/
    );

    const buildPhaseCfg = loadConfig({
      NODE_ENV: 'production',
      NEXT_PHASE: 'phase-production-build',
    });
    assert.ok(buildPhaseCfg.auth.sessionSecret.length >= 32);

    const prodValidCfg = loadConfig({
      NODE_ENV: 'production',
      AUTH_SECRET: '0123456789abcdef0123456789abcdef',
    });
    assert.equal(prodValidCfg.auth.sessionSecret, '0123456789abcdef0123456789abcdef');
  });

  it('enforces API key scope hierarchy, revocation, and blocks unauthenticated account impersonation', async () => {
    assert.equal(hasApiKeyScope(['*'], 'chat:stream'), true);
    assert.equal(hasApiKeyScope(['automations:*'], 'automations:trigger'), true);
    assert.equal(hasApiKeyScope(['automations:read'], 'automations:trigger'), false);
    assert.equal(hasApiKeyScope(['chat:stream'], 'automations:trigger'), false);
    assert.equal(hasApiKeyScope([], 'chat:stream'), false);

    // Unauthenticated request attempting to access another named account via body/header/query is rejected
    const req = new NextRequest('http://localhost:3000/api/v1/sessions?user_id=alice', {
      method: 'GET',
    });
    const impersonateAttempt = await resolveRequestAuth(req);
    assert.equal(impersonateAttempt.authenticated, false);
    assert.equal(impersonateAttempt.status, 401);

    // Valid signed session cookie resolves cleanly to cookie username
    const token = signSessionToken(
      { userId: 'usr_alice', username: 'alice' },
      appConfig.auth.sessionSecret,
      3600
    );
    const cookieReq = new NextRequest('http://localhost:3000/api/v1/sessions', {
      headers: {
        cookie: `agent_kit_session=${token}`,
        'x-user-id': 'bob', // must not override authenticated cookie identity
      },
    });
    const cookieAuth = await resolveRequestAuth(cookieReq, 'bob', undefined, {
      checkRevoked: async () => false,
    });
    assert.equal(cookieAuth.authenticated, true);
    assert.equal(cookieAuth.userId, 'alice');

    // Revoked session cookie is rejected with 401
    const revokedAuth = await resolveRequestAuth(cookieReq, undefined, undefined, {
      checkRevoked: async () => true,
    });
    assert.equal(revokedAuth.authenticated, false);
    assert.equal(revokedAuth.status, 401);
  });

  it('strips internal orchestrator fields from chat payloads, enforces allowed_tools, and blocks path traversal', () => {
    const parsed = validateBody(chatStreamSchema, {
      messages: [{ role: 'user', content: 'hi' }],
      session_id: 'sess_abc-123',
      depth: 99,
      headless: true,
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal('depth' in parsed.data, false);
      assert.equal('headless' in parsed.data, false);
    }

    // Rejects invalid path-traversal session_id
    assert.equal(
      validateBody(chatStreamSchema, {
        messages: [{ role: 'user', content: 'hi' }],
        session_id: '../other-user',
      }).ok,
      false
    );

    // Safe identifier & filename checks
    assert.equal(isSafeIdentifier('sess_abc-123'), true);
    assert.equal(isSafeIdentifier('../etc'), false);
    assert.equal(isSafeIdentifier('user/id'), false);

    assert.equal(sanitizeFilename('report_2026.csv'), 'report_2026.csv');
    assert.equal(sanitizeFilename('..'), null);
    assert.equal(sanitizeFilename('.env'), null);
    assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');

    // allowed_tools allowlist enforcement
    assert.equal(isToolAllowed('serp_search', undefined), true);
    assert.equal(isToolAllowed('serp_search', ['serp_search']), true);
    assert.equal(isToolAllowed('run_linux_sandbox', ['serp_search']), false);
    assert.equal(isToolAllowed('github_list_issues', ['github:*']), true);
    assert.equal(isToolAllowed('postgres_query', ['github:*']), false);
  });
});
