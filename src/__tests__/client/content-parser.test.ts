import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractChartsFromMessage,
  extractFilesFromMessage,
  parseContentSegments,
  splitThinkBlocks,
  stabilizeStreamingMarkdown,
} from '../../client/chat/content-parser';
import { extractReasoningParts } from '../../shared';

describe('content-parser', () => {
  it('splits <think> blocks cleanly even while streaming an unclosed tag', () => {
    const closed = splitThinkBlocks('<think>Step 1</think>\nFinal answer');
    assert.equal(closed.thought, 'Step 1');
    assert.equal(closed.answer, 'Final answer');

    const open = splitThinkBlocks('<think>Still reasoning');
    assert.equal(open.thought, 'Still reasoning');
    assert.equal(open.answer, '');
  });

  it('parses fenced JSON blocks alongside surrounding markdown text', () => {
    const input = [
      'Signal summary:',
      '```json',
      '{"decision": "APPROVE", "rr": 2.5}',
      '```',
      'Proceed with risk controls.',
    ].join('\n');

    const segments = parseContentSegments(input);
    assert.equal(segments.length, 3);
    assert.equal(segments[0].type, 'text');
    assert.equal(segments[1].type, 'json_card');
    assert.equal(segments[2].type, 'text');
    if (segments[1].type === 'json_card') {
      assert.deepEqual(segments[1].data, { decision: 'APPROVE', rr: 2.5 });
    }
  });

  it('extracts MongoDB-backed PNG chart URLs and legacy chart URLs without duplicating PNGs in files', () => {
    const content =
      'Saved [FILE_SAVED: btc_klines.csv | /api/v1/sessions/s1/files/btc_klines.csv] and /api/v1/sessions/s1/files/report.csv?user_id=alice';
    const toolOutputs = [
      [
        '[CHART_GENERATED: /api/v1/sessions/s1/files/chart_1.png?user_id=alice]',
        'Generated /charts/btc_levels.png and /charts/btc_levels.png',
      ].join('\n'),
    ];

    assert.deepEqual(extractChartsFromMessage({ toolOutputs }), [
      '/api/v1/sessions/s1/files/chart_1.png?user_id=alice',
      '/charts/btc_levels.png',
    ]);
    assert.deepEqual(extractFilesFromMessage({ content, toolOutputs }), [
      {
        name: 'btc_klines.csv',
        url: '/api/v1/sessions/s1/files/btc_klines.csv',
        type: 'csv',
      },
      {
        name: 'report.csv',
        url: '/api/v1/sessions/s1/files/report.csv?user_id=alice',
        type: 'csv',
      },
    ]);
  });

  it('closes unclosed markdown fences, inline code, and bold markers during streaming', () => {
    assert.equal(stabilizeStreamingMarkdown('```ts\nconst x = 1;'), '```ts\nconst x = 1;\n```');
    assert.equal(stabilizeStreamingMarkdown('Use `myFunc'), 'Use `myFunc`');
    assert.equal(stabilizeStreamingMarkdown('This is **important'), 'This is **important**');
    const balanced = '```ts\nconst x = 1;\n```\n\nAll **good** with `code`.';
    assert.equal(stabilizeStreamingMarkdown(balanced), balanced);
  });

  it('extracts multi-provider reasoning parts with strict deduplication priority', () => {
    // Priority 1: structured content blocks beat additional_kwargs (no duplication)
    assert.deepEqual(
      extractReasoningParts([{ type: 'thinking', thinking: '<think>Block thought</think>' }], {
        reasoning_content: 'Kwargs duplicate',
      }),
      ['Block thought']
    );

    // LangChain v1 reasoning + OpenAI Responses summary blocks
    assert.deepEqual(
      extractReasoningParts([
        { type: 'reasoning', reasoning: 'LC v1 reasoning' },
        { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Responses summary' }] },
      ]),
      ['LC v1 reasoning', 'Responses summary']
    );

    // Gemini thought-flagged text block
    assert.deepEqual(
      extractReasoningParts([{ type: 'text', text: 'Gemini internal step', thought: true }]),
      ['Gemini internal step']
    );

    // Priority 2: fallback to additional_kwargs stops at first matching key
    assert.deepEqual(
      extractReasoningParts('plain answer', {
        reasoning_content: 'Primary kw reasoning',
        reasoning: 'Secondary kw duplicate',
      }),
      ['Primary kw reasoning']
    );
  });
});
