import { type NextRequest, NextResponse } from 'next/server';
import { compactConversationHistory } from '@/agent/context/history-compactor';
import { appConfig } from '@/infra/config/env';
import { ChatSessionRepository } from '@/infra/db/chat-repo';
import { createOpenAIClient } from '@/infra/llm-providers/openai-client';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { resolveRequestAuth } from '@/server/http/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { sessionId } = await context.params;
    const session = await ChatSessionRepository.getSession(sessionId);
    if (!session || String(session.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ detail: 'Session not found' }, { status: 404 });
    }

    const stored = await ChatSessionRepository.getMessages(sessionId);
    const keepRecent = appConfig.agent.compactKeepRecent;
    if (stored.length <= keepRecent) {
      return NextResponse.json({
        success: true,
        compacted: false,
        message: 'Conversation is already compact.',
      });
    }

    const { client, model } = createOpenAIClient();
    const result = await compactConversationHistory({
      client,
      model: session.model || model,
      history: stored
        .filter((m) => m.content)
        .map((m) => ({ role: String(m.role), content: String(m.content) })),
      maxContextTokens: 1,
      keepRecentMessages: keepRecent,
      signal: req.signal,
    });

    if (!result.compacted || !result.summary) {
      return NextResponse.json({
        success: true,
        compacted: false,
        message: 'Conversation did not require compaction.',
      });
    }

    const dbUpdate = await ChatSessionRepository.compactMessages(
      sessionId,
      result.summary,
      keepRecent
    );

    return NextResponse.json({
      success: true,
      compacted: true,
      summary: result.summary,
      tokens_before: result.tokensBefore,
      tokens_after: result.tokensAfter,
      ...dbUpdate,
    });
  });
}
