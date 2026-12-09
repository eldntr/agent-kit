import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFallbackModelList,
  getDefaultModelId,
  resolveLlmProvider,
} from '../../infra/llm-providers/langchain-model-factory';

describe('langchain model factory & default model resolution', () => {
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

  it('resolves explicit provider prefixes and deduplicates fallback models', () => {
    assert.deepEqual(resolveLlmProvider('deepseek/deepseek-chat', 'openrouter'), {
      provider: 'openrouter',
      modelName: 'deepseek/deepseek-chat',
    });
    assert.deepEqual(resolveLlmProvider('openai:gpt-4o-mini', 'openrouter'), {
      provider: 'openai',
      modelName: 'gpt-4o-mini',
    });
    assert.deepEqual(resolveLlmProvider('openrouter:qwen/qwen-2.5-72b', 'openai'), {
      provider: 'openrouter',
      modelName: 'qwen/qwen-2.5-72b',
    });
    assert.deepEqual(
      buildFallbackModelList('deepseek/deepseek-chat', [
        'deepseek/deepseek-chat',
        'google/gemini-2.0-flash-001',
        '  ',
        'google/gemini-2.0-flash-001',
        'openai:gpt-4o-mini',
      ]),
      ['google/gemini-2.0-flash-001', 'openai:gpt-4o-mini']
    );
  });
});
