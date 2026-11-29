import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ApiKeysRepository } from '@/system/db/auth-repo';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const keys = await ApiKeysRepository.listKeys(auth.userId);
    return NextResponse.json({
      success: true,
      api_keys: keys,
      total: keys.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to list API keys' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const auth = await resolveRequestAuth(req, body?.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return NextResponse.json(
        { error: 'API key name is required' },
        { status: 400 }
      );
    }

    const { record, rawKey } = await ApiKeysRepository.createKey({
      userId: auth.userId,
      name,
      scopes: Array.isArray(body?.scopes) ? body.scopes : undefined,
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
}
