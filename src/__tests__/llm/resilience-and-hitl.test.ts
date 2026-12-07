import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { ChatResult } from '@langchain/core/outputs';
import { createAppAgent } from '../../agent/runtime/create-app-agent';
import { doesToolRequireApproval } from '../../agent/policy/approval-policy';
import { getToolDomain, selectSingleStageToolBatch } from '../../agent/policy/stage-gate';

class FailingOrAnsweringChatModel extends BaseChatModel {
  constructor(
    private readonly shouldFail: boolean,
    private readonly replyText: string,
    private readonly callLog: string[],
    private readonly tag: string
  ) {
    super({});
  }

  _llmType(): string {
    return `mock-${this.tag}`;
  }

  bindTools(): this {
    return this;
  }

  async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
    this.callLog.push(this.tag);
    if (this.shouldFail) {
      throw new Error(`Simulated failure on ${this.tag}`);
    }
    return {
      generations: [{ text: this.replyText, message: new AIMessage(this.replyText) }],
    };
  }
}

describe('LangChain fallback middleware, HITL policy, compaction & stage gate', () => {
  it('switches automatically to fallback model via LangChain modelFallbackMiddleware when primary fails', async () => {
    const calls: string[] = [];
    const primary = new FailingOrAnsweringChatModel(true, '', calls, 'primary/model');
    const fallback = new FailingOrAnsweringChatModel(
      false,
      'Served cleanly by fallback model.',
      calls,
      'fallback/model'
    );

    const agent = createAppAgent({
      model: primary,
      fallbackModels: [fallback],
      tools: [],
    });

    const result = await agent.invoke({
      messages: [{ role: 'user', content: 'hi' }],
    });
    const lastMsg = result.messages[result.messages.length - 1];
    assert.deepEqual(calls, ['primary/model', 'fallback/model']);
    assert.equal(lastMsg.content, 'Served cleanly by fallback model.');
  });

  it('enforces configurable HITL approval policies', () => {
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
    assert.equal(
      doesToolRequireApproval({
        toolName: 'plugin_export_data',
        mode: 'side_effects',
        explicitRequiresApproval: false,
        policy: { alwaysRequireTools: ['plugin_*'] },
      }),
      true
    );
  });

  it('batches generic MCP domains cleanly', () => {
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
