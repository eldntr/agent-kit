import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildArtifactFilename,
  compactAndGuardToolOutput,
  compactAndPublishToolOutput,
  deduplicateFilename,
} from '../../agent/runtime/tool-output';

describe('MCP tool output compactor (filesystem-as-context)', () => {
  it('builds safe artifact filenames without path traversal for JSON and text outputs', () => {
    assert.equal(buildArtifactFilename('github_list_issues', true), 'github_list_issues.json');
    assert.equal(buildArtifactFilename('web_fetch', false), 'web_fetch.txt');
    assert.equal(buildArtifactFilename('../../etc/passwd', true), 'etc_passwd.json');
    assert.equal(buildArtifactFilename('   ', false), 'tool_output.txt');
  });

  it('keeps small outputs inline intact while offloading raw JSON/txt artifacts', () => {
    const smallPayload = [{ ok: true, status: 'ready' }];
    const smallJson = compactAndGuardToolOutput('status_check', smallPayload);
    assert.equal(smallJson.isOversized, false);
    assert.deepEqual(smallJson.compactedOutput, smallPayload);
    assert.equal(smallJson.llmString, JSON.stringify(smallPayload));
    assert.equal(smallJson.offloads.length, 1);
    assert.equal(smallJson.offloads[0].filename, 'status_check.json');
    assert.equal(smallJson.offloads[0].fileType, 'json');

    const smallText = compactAndGuardToolOutput('ping_tool', 'pong');
    assert.equal(smallText.isOversized, false);
    assert.equal(smallText.llmString, 'pong');
    assert.equal(smallText.offloads.length, 1);
    assert.equal(smallText.offloads[0].filename, 'ping_tool.txt');
    assert.equal(smallText.offloads[0].fileType, 'txt');
    assert.equal(smallText.offloads[0].content, 'pong');
  });

  it('truncates oversized outputs and handles circular references safely', () => {
    const largeRows = Array.from({ length: 120 }, (_, idx) => ({
      id: idx + 1,
      summary: 'x'.repeat(120),
    }));

    const { compactedOutput, llmString, offloads, isOversized } = compactAndGuardToolOutput(
      'metrics_fetch',
      { rows: largeRows },
      { limits: { maxToolOutputChars: 500 } }
    );

    assert.equal(isOversized, true);
    assert.ok(llmString.includes('[TRUNCATED: Output exceeded 500 chars limit'));
    assert.equal(compactedOutput, llmString);
    assert.equal(offloads.length, 1);
    assert.equal(offloads[0].filename, 'metrics_fetch.json');
    assert.ok(offloads[0].content.length > 500);

    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    const circRes = compactAndGuardToolOutput('circ_tool', circular);
    assert.equal(circRes.llmString, '{"ok":true,"self":"[Circular]"}');
  });

  it('deduplicates repeated filenames and surfaces artifact publish warnings cleanly', async () => {
    const used = new Set<string>();
    assert.equal(deduplicateFilename('query.json', used), 'query.json');
    assert.equal(deduplicateFilename('query.json', used), 'query_2.json');
    assert.equal(deduplicateFilename('query.json', used), 'query_3.json');

    const warnings: string[] = [];
    const res = await compactAndPublishToolOutput({
      toolName: 'metrics_fetch',
      rawOutput: [
        { region: 'US', total: 10 },
        { region: 'EU', total: 20 },
      ],
      sessionId: 'sess_1',
      usedFilenames: new Set(['metrics_fetch.json']),
      artifactsPort: {
        publishSessionArtifact: async () => {
          throw new Error('disk full');
        },
      },
      onWarning: (msg) => warnings.push(msg),
    });

    assert.equal(res.artifacts.length, 0);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes('metrics_fetch_2.json'));
  });

  it('invokes summarizeOversized only for oversized outputs and falls back cleanly on error', async () => {
    let summarizerCalls = 0;
    const publishStub = {
      publishSessionArtifact: async (p: {
        sessionId: string;
        filename: string;
        mimeType?: string;
      }) => ({
        kind: 'file' as const,
        name: p.filename,
        url: `/api/v1/sessions/${p.sessionId}/files/${p.filename}`,
        mimeType: p.mimeType || 'application/octet-stream',
      }),
    };

    const smallRes = await compactAndPublishToolOutput({
      toolName: 'small_tool',
      rawOutput: { ok: true },
      sessionId: 'sess_1',
      limits: { maxToolOutputChars: 500 },
      artifactsPort: publishStub,
      summarizeOversized: async () => {
        summarizerCalls += 1;
        return 'should not run';
      },
    });
    assert.equal(summarizerCalls, 0);
    assert.ok(smallRes.llmString.includes('{"ok":true}'));

    const bigPayload = { data: 'a'.repeat(800) };
    let capturedPath = '';
    const bigRes = await compactAndPublishToolOutput({
      toolName: 'big_tool',
      rawOutput: bigPayload,
      sessionId: 'sess_1',
      limits: { maxToolOutputChars: 200 },
      artifactsPort: publishStub,
      summarizeOversized: async ({ artifactPath }) => {
        summarizerCalls += 1;
        capturedPath = artifactPath || '';
        return 'Summarized 800 chars of payload.';
      },
    });
    assert.equal(summarizerCalls, 1);
    assert.equal(capturedPath, 'data/big_tool.json');
    assert.ok(bigRes.llmString.startsWith('Summarized 800 chars of payload.'));
    assert.ok(bigRes.llmString.includes('[TOOL_OUTPUT_SAVED: data/big_tool.json'));

    const warnings: string[] = [];
    const fallbackRes = await compactAndPublishToolOutput({
      toolName: 'big_tool',
      rawOutput: bigPayload,
      sessionId: 'sess_1',
      limits: { maxToolOutputChars: 200 },
      artifactsPort: publishStub,
      summarizeOversized: async () => {
        throw new Error('secondary LLM timeout');
      },
      onWarning: (msg) => warnings.push(msg),
    });
    assert.equal(warnings.length, 1);
    assert.ok(fallbackRes.llmString.includes('[TRUNCATED: Output exceeded 200 chars limit'));
  });
});
