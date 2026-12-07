import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatLangGraphSseFrames } from '../../server/use-cases/chat/start-chat-stream';

describe('formatLangGraphSseFrames', () => {
  it('emits event: messages for lg_message frames and suppresses redundant thought/answer custom frames', () => {
    const lgFrames = formatLangGraphSseFrames({
      step: 'lg_message',
      lg_message: [{ type: 'ai', id: 'msg_1', content: 'Hello' }, { langgraph_node: 'model' }],
    });
    assert.equal(lgFrames.length, 1);
    assert.match(lgFrames[0], /^event: messages\ndata: /);
    const payload = JSON.parse(lgFrames[0].split('data: ')[1].trim());
    assert.equal(payload[0].content, 'Hello');

    assert.deepEqual(formatLangGraphSseFrames({ step: 'answer', delta: 'Hello' }), []);
    assert.deepEqual(formatLangGraphSseFrames({ step: 'thought', delta: 'Hmm' }), []);
    assert.deepEqual(
      formatLangGraphSseFrames({ step: 'action', tool: 'run_python_sandbox', input: {} }),
      []
    );
    assert.deepEqual(
      formatLangGraphSseFrames({ step: 'observation', tool: 'run_python_sandbox', output: 'ok' }),
      []
    );
  });

  it('emits event: values (__interrupt__) and custom frames on approval_required', () => {
    const frames = formatLangGraphSseFrames({
      step: 'approval_required',
      approval_id: 'apr_99',
      tool: 'run_linux_sandbox',
      input: { code: 'pwd' },
    });
    assert.equal(frames.length, 2);
    assert.match(frames[0], /^event: values\ndata: /);
    assert.match(frames[1], /^event: custom\ndata: /);
    const interruptPayload = JSON.parse(frames[0].split('data: ')[1].trim());
    assert.equal(interruptPayload.__interrupt__[0].id, 'apr_99');
    assert.equal(interruptPayload.__interrupt__[0].value.tool, 'run_linux_sandbox');
  });

  it('emits event: error frames for error events and event: custom for metadata steps', () => {
    const errFrames = formatLangGraphSseFrames({ step: 'error', error: 'Upstream failed' });
    assert.equal(errFrames.length, 1);
    assert.match(errFrames[0], /^event: error\ndata: /);
    assert.equal(JSON.parse(errFrames[0].split('data: ')[1].trim()).message, 'Upstream failed');

    const usageFrames = formatLangGraphSseFrames({
      step: 'usage',
      usage: {
        model: 'gpt-4o',
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        duration_ms: 100,
      },
    });
    assert.equal(usageFrames.length, 1);
    assert.match(usageFrames[0], /^event: custom\ndata: /);
  });
});
