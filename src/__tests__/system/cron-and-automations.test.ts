import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCronMinuteKey,
  isValidCronExpression,
  matchesCronExpression,
} from '../../server/workers/cron-scheduler';
import { extractStructuredJson } from '../../server/use-cases/automations/run-automation';
import {
  registerAutomationPostPlugin,
  resolveAutomationPlugins,
  runAutomationPostPlugins,
  unregisterAutomationPostPlugin,
} from '../../server/use-cases/automations/plugins';
import type { AutomationRecord } from '../../infra/db/automation-repo';

function makeAutomation(overrides: Partial<AutomationRecord> = {}): AutomationRecord {
  return {
    id: 'auto_generic',
    user_id: 'default',
    name: 'Support Triage',
    slug: 'support-triage',
    description: '',
    allowed_tools: [],
    active_skills: [],
    output_mode: 'json',
    require_approval: false,
    plugins: [],
    is_active: true,
    execution_count: 0,
    last_executed_at: null,
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

describe('cron matcher & generic pluggable automations', () => {
  it('validates and evaluates 5-field cron expressions accurately', () => {
    assert.equal(isValidCronExpression('*/15 * * * *'), true);
    assert.equal(isValidCronExpression('30 9-17 * * 1,3,5'), true);
    assert.equal(isValidCronExpression('0 0 1 1 0'), true);
    assert.equal(isValidCronExpression('0 0 * * 7'), true);

    assert.equal(isValidCronExpression('* * * *'), false);
    assert.equal(isValidCronExpression('60 * * * *'), false);
    assert.equal(isValidCronExpression('0 25 * * *'), false);
    assert.equal(isValidCronExpression('bad cron'), false);

    // Wed 2026-11-25 14:30:00 UTC (dow = 3)
    const sampleDate = new Date(Date.UTC(2026, 10, 25, 14, 30, 0));
    assert.equal(matchesCronExpression('30 14 * * *', sampleDate), true);
    assert.equal(matchesCronExpression('*/15 9-17 * * 1,3,5', sampleDate), true);
    assert.equal(matchesCronExpression('*/20 * * * *', sampleDate), false);
    assert.equal(matchesCronExpression('30 14 * * 1', sampleDate), false);

    assert.equal(formatCronMinuteKey(sampleDate), '2026-11-25T14:30Z');
  });

  it('extracts structured JSON and resolves plugins strictly without domain hardcoding', () => {
    const fenced = 'Analysis complete.\n```json\n{"decision":"APPROVE","confidence_score":88}\n```';
    assert.deepEqual(extractStructuredJson(fenced), {
      decision: 'APPROVE',
      confidence_score: 88,
    });
    assert.equal(extractStructuredJson('No JSON output here'), null);

    const emptyAuto = makeAutomation({ plugins: [] });
    assert.equal(resolveAutomationPlugins(emptyAuto, {}).size, 0);

    // Even a signal-decision slug gets zero hardcoded fallback plugins when plugins is unset
    const unsetSignalAuto = makeAutomation({
      id: 'auto_signal_decision',
      slug: 'signal-decision',
      plugins: undefined,
    });
    assert.equal(resolveAutomationPlugins(unsetSignalAuto, {}).size, 0);

    const webhookAuto = makeAutomation({
      plugins: ['webhook:notify_service', 'webhook:https://example.com/hook'],
    });
    const resolved = resolveAutomationPlugins(webhookAuto, {
      webhook_url: 'https://override.example.com/cb',
      dispatch_service: 'audit_log',
    });
    assert.deepEqual(
      [...resolved],
      [
        'webhook:notify_service',
        'webhook:https://example.com/hook',
        'webhook:https://override.example.com/cb',
        'webhook:audit_log',
      ]
    );
  });

  it('dispatches generic webhooks, invokes registered plugins, and honors skip_dispatch', async () => {
    const auto = makeAutomation({
      plugins: ['custom_audit', 'webhook:https://hooks.example.test/events'],
    });

    let customCalled = 0;
    registerAutomationPostPlugin('custom_audit', async (ctx) => {
      customCalled += 1;
      return {
        target: 'custom_audit',
        dispatched: true,
        record_id: `audit_${ctx.sessionId}`,
      };
    });

    const capturedRequests: Array<{ url: string; body: Record<string, any> }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      capturedRequests.push({ url: String(input), body: parsedBody });
      return new Response(JSON.stringify({ record_id: 42 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const plugins = resolveAutomationPlugins(auto, {});
      const skillJson = {
        decision: 'APPROVE',
        summary: 'All checks passed',
        custom_field: 'from-skill',
      };

      const publicDnsLookup = async () => [{ address: '93.184.216.34', family: 4 }];
      const res = await runAutomationPostPlugins({
        plugins,
        dnsLookup: publicDnsLookup,
        automation: auto,
        prompt: 'Evaluate ticket #101',
        body: { metadata: { source: 'api' } },
        sessionId: 'sess_99',
        parsedResult: skillJson,
        finalAnswer: 'Final summary',
      });

      assert.equal(customCalled, 1);
      assert.equal(res.dispatches.length, 2);
      assert.equal(res.dispatches[0].record_id, 'audit_sess_99');
      assert.equal(res.dispatches[1].dispatched, true);
      assert.equal(res.dispatches[1].record_id, 42);
      assert.equal(capturedRequests.length, 1);
      assert.equal(capturedRequests[0].url, 'https://hooks.example.test/events');
      assert.equal(capturedRequests[0].body.custom_field, 'from-skill');
      assert.equal(capturedRequests[0].body.session_id, 'sess_99');
      assert.equal(capturedRequests[0].body.automation_slug, 'support-triage');
      assert.equal(capturedRequests[0].body.raw_input.raw_text, 'Evaluate ticket #101');

      // Skill-controlled skip_dispatch suppresses dispatch completely
      const skippedBySkill = await runAutomationPostPlugins({
        plugins,
        automation: auto,
        prompt: 'Evaluate ticket #102',
        body: {},
        sessionId: 'sess_100',
        parsedResult: { decision: 'SKIP', skip_dispatch: true },
        finalAnswer: 'Skipped by skill',
      });
      assert.equal(skippedBySkill.dispatches.length, 0);
      assert.equal(capturedRequests.length, 1);

      // Caller-controlled skip_dispatch suppresses dispatch completely
      const skippedByBody = await runAutomationPostPlugins({
        plugins,
        automation: auto,
        prompt: 'Evaluate ticket #103',
        body: { skip_dispatch: true },
        sessionId: 'sess_101',
        parsedResult: skillJson,
        finalAnswer: 'Skipped by caller',
      });
      assert.equal(skippedByBody.dispatches.length, 0);
      assert.equal(capturedRequests.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
      unregisterAutomationPostPlugin('custom_audit');
    }
  });
});
