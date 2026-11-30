import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compactAndGuardToolOutput,
  determineCsvFilename,
  extractTabularRows,
} from '../../agent/context/output-compactor';

describe('MCP tool output compactor (domain-agnostic)', () => {
  it('extracts tabular rows from root arrays, generic wrappers, and arbitrary domain keys', () => {
    const rootArr = extractTabularRows([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ]);
    assert.equal(rootArr?.label, 'records');
    assert.equal(rootArr?.rows.length, 2);

    const genericWrapper = extractTabularRows({
      total: 2,
      items: [{ sku: 'A1' }, { sku: 'B2' }],
    });
    assert.equal(genericWrapper?.label, 'items');
    assert.equal(genericWrapper?.rows.length, 2);

    // Works structurally for arbitrary domain keys without hardcoding domain terms
    const arbitraryDomain = extractTabularRows({
      tags: ['bug', 'urgent'], // primitive array should be ignored
      issues: [
        { number: 101, title: 'Fix login' },
        { number: 102, title: 'Add tests' },
      ],
    });
    assert.equal(arbitraryDomain?.label, 'issues');
    assert.equal(arbitraryDomain?.rows.length, 2);

    // Non-tabular outputs return null
    assert.equal(extractTabularRows({ ok: true, tags: ['a', 'b'] }), null);
    assert.equal(extractTabularRows(null), null);
  });

  it('derives clean, safe, domain-agnostic CSV filenames without traversal', () => {
    assert.equal(
      determineCsvFilename('github_list_issues', { dataset: 'backend-api' }, {}, 'issues'),
      'github_list_issues_backend-api.csv'
    );
    assert.equal(
      determineCsvFilename('postgres_query', {}, {}, 'audit_events'),
      'postgres_query_audit_events.csv'
    );
    assert.equal(determineCsvFilename('analytics_fetch', {}, {}, 'records'), 'analytics_fetch.csv');
    assert.equal(
      determineCsvFilename('../../etc/passwd', { name: '../secret' }, {}, 'rows'),
      'etc_passwd_secret.csv'
    );
  });

  it('compacts oversized arrays/strings and enforces maxToolOutputChars limits', () => {
    const largeRows = Array.from({ length: 40 }, (_, idx) => ({
      id: idx + 1,
      summary: 'x'.repeat(250),
    }));

    const { compactedOutput, llmString } = compactAndGuardToolOutput('metrics_fetch', {
      rows: largeRows,
    });

    assert.ok(Array.isArray(compactedOutput.rows));
    assert.ok(compactedOutput.rows.length < 40);
    assert.ok(
      compactedOutput.rows.some(
        (item: Record<string, unknown>) => typeof item?._truncated_notice === 'string'
      )
    );
    assert.ok(llmString.length <= 5000);
  });
});
