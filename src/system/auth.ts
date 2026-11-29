import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { appConfig } from './config/env';
import { ApiKeysRepository } from './db/auth-repo';

export const SESSION_COOKIE_NAME = 'agent_kit_session';

export interface SessionTokenPayload {
  userId: string;
  username: string;
  exp: number;
}

export interface RequestAuthResult {
  authenticated: boolean;
  userId: string;
  tokenUserId?: string;
  authMethod: 'cookie' | 'api_key' | 'anonymous';
  error?: string;
  status?: 401;
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function fromBase64Url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

/**
 * Signs a session identity payload using HMAC-SHA256 with expiration timestamp.
 */
export function signSessionToken(
  payload: { userId: string; username: string },
  secret: string,
  ttlSeconds: number,
  nowMs = Date.now()
): string {
  const fullPayload: SessionTokenPayload = {
    userId: payload.userId,
    username: payload.username.trim().toLowerCase(),
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encodedPayload = toBase64Url(JSON.stringify(fullPayload));
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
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
    const parsed = JSON.parse(fromBase64Url(encodedPayload)) as SessionTokenPayload;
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
    return parsed;
  } catch {
    return null;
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
    secure:
      process.env.NODE_ENV === 'production' &&
      appConfig.app.url.startsWith('https://'),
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
  requestedBodyUserId?: unknown
): Promise<RequestAuthResult> {
  const explicitApiKey = extractApiKeyFromHeaders(req);
  if (explicitApiKey) {
    const keyRecord = await ApiKeysRepository.verifyKey(explicitApiKey);
    if (!keyRecord) {
      return {
        authenticated: false,
        userId: 'default',
        authMethod: 'api_key',
        error: 'Invalid or revoked API key',
        status: 401,
      };
    }
    return {
      authenticated: true,
      userId: keyRecord.user_id,
      tokenUserId: keyRecord.id,
      authMethod: 'api_key',
    };
  }

  const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const sessionToken = verifySessionToken(
    cookieVal,
    appConfig.auth.sessionSecret
  );
  if (sessionToken) {
    return {
      authenticated: true,
      userId: sessionToken.username,
      tokenUserId: sessionToken.userId,
      authMethod: 'cookie',
    };
  }

  const bodyUser =
    typeof requestedBodyUserId === 'string' ? requestedBodyUserId : '';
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
    userId: 'default',
    authMethod: 'anonymous',
  };
}
