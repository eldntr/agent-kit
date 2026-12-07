import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatProviderBadge, formatShortModelName } from '../../client/models/models';

describe('models helpers', () => {
  it('formats short model names across vendor/ and provider: prefixes', () => {
    assert.equal(formatShortModelName('deepseek/deepseek-chat'), 'deepseek-chat');
    assert.equal(formatShortModelName('openai:gpt-4o-mini'), 'gpt-4o-mini');
    assert.equal(formatShortModelName('openrouter:deepseek/deepseek-chat'), 'deepseek-chat');
    assert.equal(formatShortModelName(''), 'default');
  });

  it('derives provider badges from explicit prefix or provider metadata', () => {
    assert.equal(formatProviderBadge('openrouter', 'deepseek/deepseek-chat'), 'OR');
    assert.equal(formatProviderBadge('openai', 'gpt-4o-mini'), 'OAI');
    assert.equal(formatProviderBadge('openrouter', 'openai:gpt-4o-mini'), 'OAI');
    assert.equal(formatProviderBadge('anthropic', 'claude-3-5-sonnet'), 'ANT');
    assert.equal(formatProviderBadge('google', 'gemini-2.0-flash'), 'GEM');
  });
});
