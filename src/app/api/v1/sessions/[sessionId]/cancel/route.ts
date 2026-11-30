import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { cancelActiveChatTurn } from '@/server/use-cases/chat/turn-registry';

export async function POST(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { sessionId } = await context.params;
    const cancelled = cancelActiveChatTurn(sessionId, auth.userId);
    return NextResponse.json({
      success: true,
      session_id: sessionId,
      cancelled,
    });
  });
}
