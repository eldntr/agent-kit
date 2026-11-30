import { type NextRequest, NextResponse } from 'next/server';
import { resolvePendingApprovalAsync } from '@/infra/redis/approval-broker';
import { resolveRequestAuth } from '@/server/http/auth';
import { withApiHandler } from '@/server/http/api-handler';
import { approvalDecisionSchema, parseJsonBody } from '@/server/http/validation';

export async function POST(req: NextRequest, context: { params: Promise<{ approvalId: string }> }) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, approvalDecisionSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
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
  });
}
