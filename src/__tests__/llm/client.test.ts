import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDefaultModelId } from '../../infra/llm-providers/openai-client';

describe('llm client default model resolution', () => {
  it('defaults to deepseek/deepseek-chat when env is empty or whitespace', () => {
    assert.equal(getDefaultModelId({}), 'deepseek/deepseek-chat');
    assert.equal(getDefaultModelId({ OPENROUTER_MODEL: '   ' }), 'deepseek/deepseek-chat');
  });

  it('uses explicit trimmed OPENROUTER_MODEL override', () => {
    assert.equal(
      getDefaultModelId({
        OPENROUTER_MODEL: '  anthropic/claude-3.5-sonnet  ',
      }),
      'anthropic/claude-3.5-sonnet'
    );
  });
});
