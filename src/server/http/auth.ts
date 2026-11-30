import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { appConfig } from '../../infra/config/env';
import { ApiKeysRepository } from '../../infra/db/auth-repo';
import { getDb } from '../../infra/db/connection';
import { setRequestLogFields } from '../../infra/observability/logger';
import { getRedisClient, redisKey } from '../../infra/redis/client';

export const SESSION_COOKIE_NAME = 'agent_kit_session';

export interface SessionTokenPayload {
  jti: string;
  userId: string;
  username: string;
  exp: number;
}

export interface RequestAuthResult {
  authenticated: boolean;
  userId: string;
  canonicalUserId?: string;
  tokenUserId?: string;
  authMethod: 'cookie' | 'api_key' | 'anonymous';
  scopes?: string[];
  error?: string;
  status?: 401 | 403;
}

function isCanonicalUserIdEnabled(): boolean {
  return process.env.AUTH_CANONICAL_USER_ID?.trim().toLowerCase() === 'true';
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function fromBase64Url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

/**
 * Checks whether an API key's granted `scopes` permit `requiredScope`.
 */
export function hasApiKeyScope(
  scopes: ReadonlyArray<string> | undefined,
  requiredScope?: string
): boolean {
  if (!requiredScope) return true;
  if (!Array.isArray(scopes) || scopes.length === 0) return false;
  const req = requiredScope.trim().toLowerCase();
  const [reqDomain] = req.split(':');

  for (const raw of scopes) {
    const scope = String(raw || '')
      .trim()
      .toLowerCase();
    if (!scope) continue;
    if (scope === '*' || scope === req) return true;
    if (scope.endsWith(':*') && scope.slice(0, -2) === reqDomain) return true;
  }
  return false;
}

/**
 * Signs a session identity payload using HMAC-SHA256 with unique `jti` and expiration.
 */
export function signSessionToken(
  payload: { userId: string; username: string },
  secret: string,
  ttlSeconds: number,
  nowMs = Date.now()
): string {
  const fullPayload: SessionTokenPayload = {
    jti: crypto.randomUUID(),
    userId: payload.userId,
    username: payload.username.trim().toLowerCase(),
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encodedPayload = toBase64Url(JSON.stringify(fullPayload));
  const sig = crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed session cookie token and checks expiry.
 */
export function verifySessionToken(
  token: string | undefined,
  secret: string,
  nowMs = Date.now()
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload)) as Partial<SessionTokenPayload>;
    if (
      !parsed ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Math.floor(nowMs / 1000) >= parsed.exp) {
      return null;
    }
    return {
      jti: typeof parsed.jti === 'string' && parsed.jti ? parsed.jti : encodedPayload.slice(0, 24),
      userId: parsed.userId,
      username: parsed.username,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Revokes an active session cookie token until its expiration timestamp.
 */
export async function revokeSessionToken(token: string | undefined): Promise<void> {
  const verified = verifySessionToken(token, appConfig.auth.sessionSecret);
  if (!verified?.jti) return;

  const remainingSec = Math.max(1, verified.exp - Math.floor(Date.now() / 1000));
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.set(redisKey('revoked_jti', verified.jti), '1', 'EX', remainingSec);
    } catch {
      // Fall through to MongoDB persistence
    }
  }

  try {
    const db = await getDb();
    await db.collection('revoked_tokens').updateOne(
      { jti: verified.jti },
      {
        $setOnInsert: {
          jti: verified.jti,
          user_id: verified.username,
          expires_at: new Date(verified.exp * 1000),
          revoked_at: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch {
    // Non-fatal if DB unreachable during logout
  }
}

export async function isSessionTokenRevoked(jti: string): Promise<boolean> {
  if (!jti) return false;
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      const exists = await redis.get(redisKey('revoked_jti', jti));
      if (exists !== null) return true;
    } catch {
      // Fall back to MongoDB lookup
    }
  }

  try {
    const db = await getDb();
    const found = await db
      .collection('revoked_tokens')
      .findOne({ jti }, { projection: { _id: 1 } });
    return Boolean(found);
  } catch {
    return false;
  }
}

export function attachSessionCookie(
  res: NextResponse,
  user: { userId: string; username: string }
): void {
  const token = signSessionToken(
    user,
    appConfig.auth.sessionSecret,
    appConfig.auth.sessionTtlSeconds
  );
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: appConfig.auth.sessionTtlSeconds,
    secure: process.env.NODE_ENV === 'production' && appConfig.app.url.startsWith('https://'),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

function extractApiKeyFromHeaders(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const keyHeader = req.headers.get('x-api-key')?.trim();
  if (keyHeader) return keyHeader;
  return null;
}

/**
 * Resolves caller identity from API Key or signed HttpOnly session cookie.
 * Blocks unauthenticated impersonation of named accounts even when `requireLogin=false`.
 */
export async function resolveRequestAuth(
  req: NextRequest,
  requestedBodyUserId?: unknown,
  requiredScope?: string,
  options?: {
    checkRevoked?: (jti: string) => Promise<boolean>;
  }
): Promise<RequestAuthResult> {
  const explicitApiKey = extractApiKeyFromHeaders(req);
  if (explicitApiKey) {
    const keyRecord = await ApiKeysRepository.verifyKey(explicitApiKey);
    if (!keyRecord) {
      return {
        authenticated: false,
        userId: 'default',
        authMethod: 'api_key',
        error: 'Invalid, expired, or revoked API key',
        status: 401,
      };
    }
    const keyCanonical = keyRecord.owner_id?.trim() || undefined;
    const effectiveKeyUserId =
      isCanonicalUserIdEnabled() && keyCanonical ? keyCanonical : keyRecord.user_id;

    if (!hasApiKeyScope(keyRecord.scopes, requiredScope)) {
      return {
        authenticated: true,
        userId: effectiveKeyUserId,
        ...(keyCanonical ? { canonicalUserId: keyCanonical } : {}),
        tokenUserId: keyRecord.id,
        authMethod: 'api_key',
        scopes: keyRecord.scopes,
        error: `API key missing required scope '${requiredScope}'`,
        status: 403,
      };
    }
    setRequestLogFields({ userId: effectiveKeyUserId });
    return {
      authenticated: true,
      userId: effectiveKeyUserId,
      ...(keyCanonical ? { canonicalUserId: keyCanonical } : {}),
      tokenUserId: keyRecord.id,
      authMethod: 'api_key',
      scopes: keyRecord.scopes,
    };
  }

  const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const sessionToken = verifySessionToken(cookieVal, appConfig.auth.sessionSecret);
  if (sessionToken) {
    const checkRevoked = options?.checkRevoked ?? isSessionTokenRevoked;
    if (await checkRevoked(sessionToken.jti)) {
      return {
        authenticated: false,
        userId: 'default',
        authMethod: 'cookie',
        error: 'Session has been revoked. Please log in again.',
        status: 401,
      };
    }
    const effectiveCookieUserId =
      isCanonicalUserIdEnabled() && sessionToken.userId
        ? sessionToken.userId
        : sessionToken.username;
    setRequestLogFields({ userId: effectiveCookieUserId });
    return {
      authenticated: true,
      userId: effectiveCookieUserId,
      canonicalUserId: sessionToken.userId,
      tokenUserId: sessionToken.userId,
      authMethod: 'cookie',
      scopes: ['*'],
    };
  }

  const bodyUser = typeof requestedBodyUserId === 'string' ? requestedBodyUserId : '';
  const requestedUser = (
    bodyUser ||
    req.headers.get('x-user-id') ||
    req.nextUrl.searchParams.get('user_id') ||
    ''
  )
    .trim()
    .toLowerCase();

  if (appConfig.auth.requireLogin) {
    return {
      authenticated: false,
      userId: 'default',
      authMethod: 'anonymous',
      error: 'Authentication required',
      status: 401,
    };
  }

  if (requestedUser && requestedUser !== 'default') {
    return {
      authenticated: false,
      userId: 'default',
      authMethod: 'anonymous',
      error: `Authentication required to access account '${requestedUser}'`,
      status: 401,
    };
  }

  return {
    authenticated: false,
    userId: isCanonicalUserIdEnabled() ? 'user_default' : 'default',
    canonicalUserId: 'user_default',
    authMethod: 'anonymous',
  };
}
