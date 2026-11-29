import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChartPlacementPlan,
  extractChartsFromMessage,
  extractFilesFromMessage,
  parseContentSegments,
} from '../../client/features/chat/content-parser';
import type { ChatMessage, MessageBlock } from '../../shared';

describe('content-parser', () => {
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
    const msg: ChatMessage = {
      id: 'm1',
      role: 'assistant',
      content:
        'Saved [FILE_SAVED: btc_klines.csv | /api/v1/sessions/s1/files/btc_klines.csv] and /api/v1/sessions/s1/files/report.csv?user_id=alice',
      tools: [
        {
          tool: 'run_python_sandbox',
          input: {},
          output: [
            '[CHART_GENERATED: /api/v1/sessions/s1/files/chart_1.png?user_id=alice]',
            'Generated /charts/btc_levels.png and /charts/btc_levels.png',
          ].join('\n'),
          status: 'done',
        },
      ],
    };

    assert.deepEqual(extractChartsFromMessage(msg), [
      '/api/v1/sessions/s1/files/chart_1.png?user_id=alice',
      '/charts/btc_levels.png',
    ]);
    assert.deepEqual(extractFilesFromMessage(msg), [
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

  it('deterministically assigns standalone charts at most once per chart URL', () => {
    const blocks: MessageBlock[] = [
      {
        type: 'text',
        content: 'Overview:\n```json\n{"status": "ok"}\n```',
      },
      {
        type: 'text',
        content: 'Follow-up commentary.',
      },
    ];

    const plan = buildChartPlacementPlan(blocks, [
      '/api/v1/sessions/s1/files/chart_1.png?user_id=alice',
    ]);
    assert.deepEqual(plan.beforeSegmentCharts.get('0:1'), [
      '/api/v1/sessions/s1/files/chart_1.png?user_id=alice',
    ]);
    assert.equal(plan.afterBlockCharts.size, 0);
    assert.deepEqual(plan.trailingCharts, []);
  });
});
