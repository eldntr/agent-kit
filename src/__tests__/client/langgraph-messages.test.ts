import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { Message, ToolCallWithResult } from '@langchain/langgraph-sdk';
import {
  extractMessageText,
  findPrecedingUserPrompt,
  toLangGraphInitialValues,
} from '../../client/chat/message-helpers';
import type { BackendRawMessage, PendingToolApproval } from '../../shared';

const requireFromWorkspace = createRequire(path.join(process.cwd(), 'package.json'));
const { getToolCallsWithResults } = requireFromWorkspace('@langchain/langgraph-sdk/utils') as {
  getToolCallsWithResults: (messages: Message[]) => ToolCallWithResult[];
};

describe('LangGraph native message conversion and tool pairing', () => {
  it('converts stored MongoDB messages + pending interrupts and pairs tool calls via SDK utils', () => {
    const raw: BackendRawMessage[] = [
      { id: 'u1', role: 'user', content: 'Analyze BTC' },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Current BTC ticker fetched.',
        thoughts: ['Fetch ticker first'],
        tool_traces: [
          {
            id: 'tc_1',
            tool: 'fetch_btc',
            input: { symbol: 'BTCUSDT' },
            output: '{"price": 95000}',
          },
        ],
        usage: {
          model: 'gpt-4o',
          prompt_tokens: 100,
          completion_tokens: 40,
          total_tokens: 140,
          duration_ms: 500,
        },
        artifacts: [{ kind: 'file', name: 'out.csv', url: '/api/v1/sessions/s1/files/out.csv' }],
      },
      { id: 'u2', role: 'user', content: 'Run python analysis' },
    ];
    const pending: PendingToolApproval[] = [
      {
        approval_id: 'apr_1',
        tool: 'run_python_sandbox',
        input: { code: 'print(1)' },
        tool_call_id: 'tc_2',
        status: 'pending',
      },
    ];

    const state = toLangGraphInitialValues(raw, pending);
    assert.equal(state.__interrupt__.length, 1);
    assert.equal(state.__interrupt__[0].id, 'apr_1');

    // [human u1, ai a1, tool tc_1, human u2, ai pending_apr_1]
    assert.equal(state.messages.length, 5);
    assert.equal(state.messages[0].type, 'human');
    assert.equal(state.messages[1].type, 'ai');
    assert.equal(state.messages[2].type, 'tool');
    assert.equal(state.messages[3].type, 'human');
    assert.equal(state.messages[4].type, 'ai');

    const paired = getToolCallsWithResults(state.messages);
    assert.equal(paired.length, 2);
    assert.equal(paired[0].state, 'completed');
    assert.equal(paired[0].call.name, 'fetch_btc');
    assert.equal(paired[1].state, 'pending');
    assert.equal(paired[1].call.name, 'run_python_sandbox');
  });

  it('extracts preceding human prompt text for retry/export helpers', () => {
    const state = toLangGraphInitialValues([
      { id: 'u1', role: 'user', content: 'Run portfolio check' },
      { id: 'a1', role: 'assistant', content: 'All good.' },
    ]);
    assert.equal(extractMessageText(state.messages[0].content), 'Run portfolio check');
    assert.equal(findPrecedingUserPrompt(state.messages, 1), 'Run portfolio check');
    assert.equal(findPrecedingUserPrompt(state.messages, 0), undefined);
  });
});
