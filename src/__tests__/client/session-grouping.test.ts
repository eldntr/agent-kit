import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getCleanAutomationSessionTitle,
  getSessionDecision,
  isAutomationSession,
  partitionAndGroupSessions,
} from '../../client/features/sidebar/session-grouping';
import type { ChatSession } from '../../shared';

function makeSession(overrides: Partial<ChatSession>): ChatSession {
  return {
    id: 's1',
    userId: 'default',
    title: 'General Chat',
    memory: [],
    todos: [],
    messages: [],
    loaded: true,
    ...overrides,
  };
}

describe('session-grouping', () => {
  it('identifies automation vs direct sessions and extracts decisions/titles', () => {
    const auto = makeSession({
      id: 'auto_signal-decision_1',
      automation_slug: 'signal-decision',
      automation_name: 'Signal Decision',
      title: '⚡ [Signal Decision] [APPROVE] BTCUSDT Long',
    });
    const direct = makeSession({
      id: 'chat-1',
      title: 'ETH Macro Outlook',
    });

    assert.equal(isAutomationSession(auto), true);
    assert.equal(isAutomationSession(direct), false);
    assert.equal(getSessionDecision(auto), 'APPROVE');
    assert.equal(getCleanAutomationSessionTitle(auto), 'BTCUSDT Long');

    const grouped = partitionAndGroupSessions([auto, direct], '');
    assert.equal(grouped.automationSessions.length, 1);
    assert.equal(grouped.directSessions.length, 1);
    assert.equal(grouped.automationGroups['Signal Decision']?.length, 1);

    const searched = partitionAndGroupSessions([auto, direct], 'eth');
    assert.equal(searched.automationSessions.length, 0);
    assert.equal(searched.directSessions.length, 1);
  });
});
