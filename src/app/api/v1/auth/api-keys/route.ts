import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { ApiKeysRepository } from '@/infra/db/auth-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { createApiKeySchema, parseJsonBody } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
    }

    const keys = await ApiKeysRepository.listKeys(auth.userId);
    return NextResponse.json({
      success: true,
      api_keys: keys,
      total: keys.length,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    try {
      const parsed = await parseJsonBody(req, createApiKeySchema);
      if (!parsed.ok) return parsed.response;

      const body = parsed.data;
      const auth = await resolveRequestAuth(req, body.user_id);
      if (auth.error) {
        return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
      }

      const { record, rawKey } = await ApiKeysRepository.createKey({
        userId: auth.userId,
        ownerId: auth.canonicalUserId,
        name: body.name,
        scopes: body.scopes,
        expiresInDays: body.expires_in_days,
      });

      return NextResponse.json({
        success: true,
        api_key: record,
        key: rawKey,
      });
    } catch (err: any) {
      return NextResponse.json(
        { error: err?.message || 'Failed to create API key' },
        { status: 400 }
      );
    }
  });
}
