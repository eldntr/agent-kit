import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStreamWithRetryAndFallback,
  isRetryableLlmError,
} from '../../infra/llm-providers/openai-client';
import { doesToolRequireApproval } from '../../agent/policy/approval-policy';
import { compactConversationHistory } from '../../agent/context/history-compactor';
import { getToolDomain, selectSingleStageToolBatch } from '../../agent/policy/stage-gate';
import { createPendingApproval, resolvePendingApproval } from '../../infra/redis/approval-broker';

describe('agent resilience, HITL gate, compaction & domain-agnostic stage gate', () => {
  it('classifies retryable errors, retries transient 429s, and falls back across models', async () => {
    assert.equal(isRetryableLlmError({ status: 429 }), true);
    assert.equal(isRetryableLlmError({ status: 503 }), true);
    assert.equal(isRetryableLlmError({ status: 400 }), false);
    assert.equal(isRetryableLlmError(new DOMException('Aborted', 'AbortError')), false);

    // 1. Transient 429 then success on primary
    let attempt = 0;
    const retryClient = {
      chat: {
        completions: {
          create: async () => {
            attempt += 1;
            if (attempt === 1) {
              const err = new Error('Rate limit') as Error & { status?: number };
              err.status = 429;
              throw err;
            }
            return (async function* () {})();
          },
        },
      },
    } as any;

    const retryRes = await createStreamWithRetryAndFallback({
      client: retryClient,
      primaryModel: 'primary/model',
      fallbackModels: ['fallback/model'],
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.2,
      maxRetries: 1,
      baseDelayMs: 5,
    });
    assert.equal(retryRes.modelUsed, 'primary/model');
    assert.equal(retryRes.fallbackUsed, false);
    assert.equal(attempt, 2);

    // 2. Exhausted primary fails with 503 -> switches to fallback model
    const calledModels: string[] = [];
    const statusNotes: string[] = [];
    const fallbackClient = {
      chat: {
        completions: {
          create: async (req: { model: string }) => {
            calledModels.push(req.model);
            if (req.model === 'primary/model') {
              const err = new Error('Service unavailable') as Error & { status?: number };
              err.status = 503;
              throw err;
            }
            return (async function* () {})();
          },
        },
      },
    } as any;

    const fbRes = await createStreamWithRetryAndFallback({
      client: fallbackClient,
      primaryModel: 'primary/model',
      fallbackModels: ['fallback/model'],
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.2,
      maxRetries: 0,
      baseDelayMs: 5,
      onStatus: (msg) => statusNotes.push(msg),
    });
    assert.equal(fbRes.modelUsed, 'fallback/model');
    assert.equal(fbRes.fallbackUsed, true);
    assert.deepEqual(calledModels, ['primary/model', 'fallback/model']);
    assert.ok(statusNotes.some((m) => m.includes('fallback/model')));

    // 3. Aborted signal rejects immediately
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(() =>
      createStreamWithRetryAndFallback({
        client: fallbackClient,
        primaryModel: 'primary/model',
        fallbackModels: ['fallback/model'],
        messages: [{ role: 'user', content: 'hi' }],
        temperature: 0.2,
        signal: ac.signal,
        maxRetries: 2,
        baseDelayMs: 50,
      })
    );
  });

  it('enforces configurable HITL approval policies and user isolation', async () => {
    assert.equal(
      doesToolRequireApproval({
        toolName: 'run_linux_sandbox',
        mode: 'off',
        explicitRequiresApproval: true,
      }),
      false
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'serp_search',
        mode: 'all',
        explicitRequiresApproval: false,
      }),
      true
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'run_python_sandbox',
        mode: 'side_effects',
        explicitRequiresApproval: true,
      }),
      true
    );
    // Domain-agnostic CRUD verbs across naming styles
    assert.equal(
      doesToolRequireApproval({
        toolName: 'crm_create_record',
        mode: 'side_effects',
      }),
      true
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'deleteUser',
        mode: 'side_effects',
      }),
      true
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'k8s-apply',
        mode: 'side_effects',
      }),
      false
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'db.drop_table',
        mode: 'side_effects',
      }),
      true
    );
    // Trading-specific words must NOT be hardcoded in the default core policy
    assert.equal(
      doesToolRequireApproval({
        toolName: 'catalog_order_lookup',
        mode: 'side_effects',
      }),
      false
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'buy_guide',
        mode: 'side_effects',
      }),
      false
    );
    // Operator policy adds domain verbs / glob patterns declaratively
    assert.equal(
      doesToolRequireApproval({
        toolName: 'broker_withdraw_funds',
        mode: 'side_effects',
        policy: { alwaysRequireTools: ['broker_*'] },
      }),
      true
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'place_trade_ticket',
        mode: 'side_effects',
        policy: { sideEffectVerbs: ['trade'] },
      }),
      true
    );
    // Precedence: alwaysRequireTools beats neverRequireTools and readOnlyHint
    assert.equal(
      doesToolRequireApproval({
        toolName: 'danger_delete_db',
        mode: 'side_effects',
        annotations: { readOnlyHint: true },
        trustReadOnlyAnnotation: true,
        policy: {
          alwaysRequireTools: ['danger_*'],
          neverRequireTools: ['danger_delete_db'],
        },
      }),
      true
    );
    // MCP annotations: destructiveHint / readOnlyHint=false escalate even neutral names
    assert.equal(
      doesToolRequireApproval({
        toolName: 'workspace_prune',
        mode: 'side_effects',
        annotations: { destructiveHint: true },
      }),
      true
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'workspace_sync',
        mode: 'side_effects',
        annotations: { readOnlyHint: false },
      }),
      true
    );
    // MCP readOnlyHint=true only trusts trusted system servers (prevents untrusted spoofing)
    assert.equal(
      doesToolRequireApproval({
        toolName: 'docs_create_preview',
        mode: 'side_effects',
        annotations: { readOnlyHint: true },
        trustReadOnlyAnnotation: true,
      }),
      false
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'docs_create_preview',
        mode: 'side_effects',
        annotations: { readOnlyHint: true },
        trustReadOnlyAnnotation: false,
      }),
      true
    );
    // Empty sideEffectVerbs disables heuristic; defaultForUnknownTools enables fail-closed gate
    assert.equal(
      doesToolRequireApproval({
        toolName: 'crm_create_record',
        mode: 'side_effects',
        policy: { sideEffectVerbs: [] },
      }),
      false
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'mystery_rpc_call',
        mode: 'side_effects',
        policy: { sideEffectVerbs: [], defaultForUnknownTools: true },
      }),
      true
    );
    assert.equal(
      doesToolRequireApproval({
        toolName: 'serp_search',
        mode: 'side_effects',
      }),
      false
    );

    const { approvalId, promise } = createPendingApproval({
      userId: 'alice',
      sessionId: 'sess-hitl',
      tool: 'run_linux_sandbox',
      input: { code: 'ls -la' },
      timeoutMs: 5000,
    });

    // Different user cannot resolve
    assert.equal(
      resolvePendingApproval({
        approvalId,
        userId: 'bob',
        approved: true,
      }),
      'forbidden'
    );

    // Owner approves cleanly
    assert.equal(
      resolvePendingApproval({
        approvalId,
        userId: 'alice',
        approved: true,
        note: 'Looks safe',
      }),
      'resolved'
    );

    const decision = await promise;
    assert.equal(decision.approved, true);
    assert.equal(decision.note, 'Looks safe');

    // Already consumed
    assert.equal(
      resolvePendingApproval({
        approvalId,
        userId: 'alice',
        approved: false,
      }),
      'not_found'
    );
  });

  it('compacts long histories deterministically and batches generic MCP domains cleanly', async () => {
    const shortRes = await compactConversationHistory({
      history: [{ role: 'user', content: 'hello' }],
      maxContextTokens: 4000,
      keepRecentMessages: 4,
    });
    assert.equal(shortRes.compacted, false);

    const longHistory = Array.from({ length: 12 }, (_, idx) => ({
      role: idx % 2 === 0 ? 'user' : 'assistant',
      content: `Turn ${idx}: ${'analysis '.repeat(60)}`,
    }));

    const compactedRes = await compactConversationHistory({
      history: longHistory,
      maxContextTokens: 800,
      keepRecentMessages: 4,
    });
    assert.equal(compactedRes.compacted, true);
    assert.equal(compactedRes.history.length, 5);
    assert.ok(compactedRes.history[0].content.includes('[AUTO-COMPACTED CONVERSATION SUMMARY'));
    assert.equal(compactedRes.history[4].content, longHistory[11].content);

    // Generic mcp:<prefix> grouping without hardcoded trading names
    assert.equal(getToolDomain('github_list_issues'), 'mcp:github');
    assert.equal(getToolDomain('postgres_query'), 'mcp:postgres');
    assert.equal(getToolDomain('delegate_subagent'), 'delegate');

    const batch = selectSingleStageToolBatch([
      { name: 'github_list_issues' },
      { name: 'github_get_issue' },
      { name: 'run_linux_sandbox' },
    ]);
    assert.equal(batch.activeBatch.length, 2);
    assert.equal(batch.droppedCount, 1);
  });
});
