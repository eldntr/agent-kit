import { type NextRequest, NextResponse } from 'next/server';
import { resolvePendingApprovalAsync } from '@/llm/approval';
import { resolveRequestAuth } from '@/system/auth';
import { approvalDecisionSchema, parseJsonBody } from '@/system/http/validation';

export async function POST(req: NextRequest, context: { params: Promise<{ approvalId: string }> }) {
  try {
    const parsed = await parseJsonBody(req, approvalDecisionSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { approvalId } = await context.params;
    const outcome = await resolvePendingApprovalAsync({
      approvalId,
      userId: auth.userId,
      approved: body.approved,
      note: body.note,
    });

    if (outcome === 'not_found') {
      return NextResponse.json({ error: 'Approval request not found or expired' }, { status: 404 });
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
      approved: body.approved,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to resolve approval' },
      { status: 500 }
    );
  }
}
