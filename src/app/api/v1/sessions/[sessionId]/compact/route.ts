import { NextRequest, NextResponse } from 'next/server';
import { createOpenAIClient } from '@/llm/client';
import { compactConversationHistory } from '@/llm/compactor';
import { resolveRequestAuth } from '@/system/auth';
import { appConfig } from '@/system/config/env';
import { ChatSessionRepository } from '@/system/db/chat-repo';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to compact session' },
      { status: 500 }
    );
  }
}
