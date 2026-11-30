import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NextRequest, NextResponse } from 'next/server';
import { AppError, withApiHandler } from '../../system/http/api-handler';

describe('withApiHandler & AppError', () => {
  it('propagates incoming X-Request-ID and wraps normal responses', async () => {
    const req = new NextRequest('http://localhost/api/v1/health', {
      headers: { 'x-request-id': 'req-abc-123' },
    });

    const res = await withApiHandler(
      req,
      async (ctx) => NextResponse.json({ ok: true, id: ctx.requestId }),
      { skipRateLimit: true }
    );

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Request-ID'), 'req-abc-123');
    const body = (await res.json()) as { ok: boolean; id: string };
    assert.deepEqual(body, { ok: true, id: 'req-abc-123' });
  });

  it('formats AppError cleanly with status, code, publicMessage, and request_id', async () => {
    const req = new NextRequest('http://localhost/api/v1/models');
    const res = await withApiHandler(
      req,
      async () => {
        throw new AppError(404, 'MODEL_NOT_FOUND', 'Model was not found', { model: 'x' });
      },
      { skipRateLimit: true }
    );

    assert.equal(res.status, 404);
    const reqId = res.headers.get('X-Request-ID');
    assert.ok(reqId);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.error, 'Model was not found');
    assert.equal(body.code, 'MODEL_NOT_FOUND');
    assert.equal(body.request_id, reqId);
    assert.deepEqual(body.details, { model: 'x' });
  });

  it('sanitizes unexpected exceptions to HTTP 500 without leaking raw message', async () => {
    const req = new NextRequest('http://localhost/api/v1/skills');
    const res = await withApiHandler(
      req,
      async () => {
        throw new Error('mongodb+srv://admin:supersecret@cluster0.internal/prod failed');
      },
      { skipRateLimit: true }
    );

    assert.equal(res.status, 500);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.error, 'Internal server error');
    assert.equal(body.code, 'INTERNAL_ERROR');
    assert.ok(typeof body.request_id === 'string');
    assert.ok(!JSON.stringify(body).includes('supersecret'));
  });
});
