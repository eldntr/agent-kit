import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAnswerDelta,
  applyApprovalRequired,
  applyApprovalResolved,
  applyStatusUpdate,
  applyStreamError,
  applyStreamFinish,
  applyThoughtChunk,
  applyTodoUpdate,
  applyToolAction,
  applyToolObservation,
  applyUsageUpdate,
  mapBackendMessages,
} from '../../client/features/chat/hooks/stream-reducer';
import type { BackendRawMessage, ChatSession } from '../../shared';

function makeBaseSession(): ChatSession[] {
  return [
    {
      id: 'sess-1',
      userId: 'default',
      title: 'Test Session',
      memory: [],
      todos: [],
      loaded: true,
      messages: [
        { id: 'u1', role: 'user', content: 'Analyze BTC' },
        {
          id: 'a1',
          role: 'assistant',
          content: '',
          thought: '',
          tools: [],
          todos: [],
          blocks: [],
          isStreaming: true,
        },
      ],
    },
  ];
}

describe('stream-reducer', () => {
  it('handles thought -> action -> observation -> todo -> delta -> finish immutably', () => {
    const initial = makeBaseSession();
    const afterThought = applyThoughtChunk(
      initial,
      'sess-1',
      'a1',
      '<think>Checking BTC price</think>'
    );
    const msgAfterThought = afterThought[0].messages[1];
    assert.equal(msgAfterThought.thought, 'Checking BTC price');
    assert.equal(msgAfterThought.blocks?.length, 1);
    assert.equal(msgAfterThought.blocks?.[0].type, 'reasoning_step');

    const afterAction = applyToolAction(afterThought, 'sess-1', 'a1', 'binance_get_price', {
      symbol: 'BTCUSDT',
    });
    const msgAfterAction = afterAction[0].messages[1];
    assert.equal(msgAfterAction.tools?.length, 1);
    assert.equal(msgAfterAction.tools?.[0].status, 'running');

    const afterObs = applyToolObservation(afterAction, 'sess-1', 'a1', {
      price: 95000,
    });
    const msgAfterObs = afterObs[0].messages[1];
    assert.equal(msgAfterObs.tools?.[0].status, 'done');
    assert.deepEqual(msgAfterObs.tools?.[0].output, { price: 95000 });

    const afterTodo = applyTodoUpdate(afterObs, 'sess-1', 'a1', [
      { id: 1, task: 'Fetch ticker', status: 'in_progress' },
    ]);
    assert.equal(afterTodo[0].todos.length, 1);

    const afterDelta = applyAnswerDelta(afterTodo, 'sess-1', 'a1', 'BTC trades at $95,000.');
    const msgAfterDelta = afterDelta[0].messages[1];
    assert.equal(msgAfterDelta.content, 'BTC trades at $95,000.');
    assert.equal(msgAfterDelta.blocks?.[0].type, 'reasoning_step');
    if (msgAfterDelta.blocks?.[0].type === 'reasoning_step') {
      assert.equal(msgAfterDelta.blocks[0].status, 'done');
    }

    const finished = applyStreamFinish(afterDelta, 'sess-1', 'a1');
    const finalMsg = finished[0].messages[1];
    assert.equal(finalMsg.isStreaming, false);
    assert.equal(finalMsg.todos?.[0].status, 'completed');

    // Original state must remain untouched
    assert.equal(initial[0].messages[1].thought, '');
    assert.equal(initial[0].messages[1].tools?.length, 0);
  });

  it('finalizes streaming and appends error block on stream error', () => {
    const initial = makeBaseSession();
    const errored = applyStreamError(initial, 'sess-1', 'a1', 'Network timeout');
    const msg = errored[0].messages[1];
    assert.equal(msg.isStreaming, false);
    assert.match(msg.content, /Network timeout/);
  });

  it('maps backend legacy tool blocks immutably without mutating input', () => {
    const raw: BackendRawMessage[] = [
      {
        id: 'm1',
        role: 'assistant',
        content: 'Done',
        thoughts: ['Initial thought'],
        blocks: [
          {
            type: 'reasoning_step',
            id: 'r1',
            thought: 'Step 1',
            tools: [],
            status: 'done',
          },
          {
            type: 'tool',
            id: 't1',
            tool: 'binance_get_price',
            input: { symbol: 'ETHUSDT' },
            output: { price: 3200 },
          },
        ],
      },
    ];

    const mapped = mapBackendMessages(raw);
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].blocks?.length, 1);
    if (mapped[0].blocks?.[0].type === 'reasoning_step') {
      assert.equal(mapped[0].blocks[0].tools.length, 1);
      assert.equal(mapped[0].blocks[0].tools[0].tool, 'binance_get_price');
    }
    if (raw[0].blocks?.[0].type === 'reasoning_step') {
      assert.equal(raw[0].blocks[0].tools.length, 0);
    }
  });

  it('tracks live status, HITL tool approvals, and usage metrics immutably', () => {
    const initial = makeBaseSession();
    const withStatus = applyStatusUpdate(initial, 'sess-1', 'a1', 'Compacting older turns...');
    assert.equal(withStatus[0].messages[1].statusText, 'Compacting older turns...');

    const withApproval = applyApprovalRequired(withStatus, 'sess-1', 'a1', {
      approval_id: 'apr_1',
      tool: 'run_linux_sandbox',
      input: { code: 'uname -a' },
      status: 'pending',
    });
    assert.equal(withApproval[0].messages[1].approvals?.length, 1);
    assert.equal(withApproval[0].messages[1].approvals?.[0].status, 'pending');

    const resolved = applyApprovalResolved(
      withApproval,
      'sess-1',
      'a1',
      'apr_1',
      true,
      'Approved in UI'
    );
    assert.equal(resolved[0].messages[1].approvals?.[0].status, 'approved');
    assert.equal(resolved[0].messages[1].approvals?.[0].note, 'Approved in UI');

    const withUsage = applyUsageUpdate(resolved, 'sess-1', 'a1', {
      model: 'deepseek/deepseek-chat',
      prompt_tokens: 1200,
      completion_tokens: 300,
      total_tokens: 1500,
      duration_ms: 980,
    });
    assert.equal(withUsage[0].messages[1].usage?.total_tokens, 1500);

    const finished = applyStreamFinish(withUsage, 'sess-1', 'a1');
    assert.equal(finished[0].messages[1].statusText, undefined);
    assert.equal(finished[0].messages[1].isStreaming, false);
  });

  it('matches parallel out-of-order tool observations deterministically by toolId', () => {
    const initial = makeBaseSession();
    const s1 = applyToolAction(initial, 'sess-1', 'a1', 'tool_a', { q: 1 }, 'call_a');
    const s2 = applyToolAction(s1, 'sess-1', 'a1', 'tool_b', { q: 2 }, 'call_b');

    // Observation for call_a arrives AFTER call_b started, or out-of-order
    const s3 = applyToolObservation(s2, 'sess-1', 'a1', { ok: 'A' }, 'call_a');
    const msg3 = s3[0].messages[1];
    assert.equal(msg3.tools?.[0].status, 'done');
    assert.deepEqual(msg3.tools?.[0].output, { ok: 'A' });
    assert.equal(msg3.tools?.[1].status, 'running');

    if (msg3.blocks?.[0].type === 'reasoning_step') {
      assert.equal(msg3.blocks[0].tools[0].status, 'done');
      assert.deepEqual(msg3.blocks[0].tools[0].output, { ok: 'A' });
      assert.equal(msg3.blocks[0].tools[1].status, 'running');
      assert.equal(msg3.blocks[0].status, 'running');
    }

    const s4 = applyToolObservation(s3, 'sess-1', 'a1', { ok: 'B' }, 'call_b');
    const msg4 = s4[0].messages[1];
    assert.equal(msg4.tools?.[1].status, 'done');
    assert.deepEqual(msg4.tools?.[1].output, { ok: 'B' });
    if (msg4.blocks?.[0].type === 'reasoning_step') {
      assert.equal(msg4.blocks[0].status, 'done');
    }
  });
});
