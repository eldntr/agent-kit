import { NextRequest, NextResponse } from 'next/server';
import { resolvePendingApproval } from '@/llm/approval';
import { resolveRequestAuth } from '@/system/auth';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ approvalId: string }> }
) {
  try {
    const body = await req.json().catch(() => ({}));
    const auth = await resolveRequestAuth(req, body?.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { approvalId } = await context.params;
    const outcome = resolvePendingApproval({
      approvalId,
      userId: auth.userId,
      approved: Boolean(body?.approved),
      note: typeof body?.note === 'string' ? body.note : undefined,
    });

    if (outcome === 'not_found') {
      return NextResponse.json(
        { error: 'Approval request not found or expired' },
        { status: 404 }
      );
    }
    if (outcome === 'forbidden') {
      return NextResponse.json(
        { error: 'Forbidden: approval belongs to another account' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      approval_id: approvalId,
      approved: Boolean(body?.approved),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to resolve approval' },
      { status: 500 }
    );
  }
}
