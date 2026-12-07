import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import { MemorySaver } from '@langchain/langgraph';
import { streamAgentChat } from '../../agent/runtime';
import { DEFAULT_AGENT_RUNTIME_CONFIG, type AgentRuntimePorts } from '../../agent/ports';
import { registerToolProvider, unregisterToolProvider } from '../../agent/tools';
import type { AgentEvent } from '../../agent/types';

class ScriptedMiddlewareChatModel extends BaseChatModel {
  private turnIdx = 0;

  constructor(private readonly responses: AIMessage[]) {
    super({});
  }

  _llmType(): string {
    return 'scripted-middleware';
  }

  bindTools(): this {
    return this;
  }

  async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
    const idx = Math.min(this.turnIdx, this.responses.length - 1);
    this.turnIdx += 1;
    const msg = this.responses[idx] ?? new AIMessage('Done.');
    return {
      generations: [{ text: typeof msg.content === 'string' ? msg.content : '', message: msg }],
    };
  }

  async *_streamResponseChunks(messages: BaseMessage[]): AsyncGenerator<ChatGenerationChunk> {
    const res = await this._generate(messages);
    const ai = res.generations[0].message as AIMessage;
    yield new ChatGenerationChunk({
      text: typeof ai.content === 'string' ? ai.content : '',
      message: new AIMessageChunk({
        content: ai.content,
        tool_calls: ai.tool_calls,
        tool_call_chunks: (ai.tool_calls || []).map((tc, i) => ({
          name: tc.name,
          args: JSON.stringify(tc.args || {}),
          id: tc.id,
          index: i,
        })),
      }),
    });
  }
}

function createTestPorts(
  responses: AIMessage[],
  options?: {
    sandboxImpl?: (code: string) => Promise<string>;
    sharedSaver?: MemorySaver;
  }
): {
  ports: AgentRuntimePorts;
  saver: MemorySaver;
} {
  const saver = options?.sharedSaver ?? new MemorySaver();
  const sharedModel = new ScriptedMiddlewareChatModel(responses);

  const ports: AgentRuntimePorts = {
    sessions: {
      getSession: async (sid) => ({
        id: sid,
        user_id: 'alice',
        title: 'Test',
        todos: [{ id: '1', task: 'Compute answer', status: 'pending' }],
      }),
      getMessages: async () => [],
      ensureSession: async (sid) => ({ id: sid, user_id: 'alice', title: 'Test' }),
      updateSession: async () => {},
      updateSessionTitle: async () => {},
      addMessage: async (p) => p,
      updateTodos: async (_sid, todos) => todos,
      addMemoryItem: async (_sid, f) => [f],
      removeMemoryItem: async () => [],
    },
    memories: {
      saveMemory: async (p) => ({
        id: 'm1',
        user_id: p.userId,
        content: p.content,
        category: p.category || 'general',
        tags: [],
        created_at: '',
        updated_at: '',
      }),
      listMemories: async () => [],
      searchMemories: async () => [],
      deleteMemory: async () => 0,
    },
    prompts: {
      getPrompt: async () => 'You are a test agent.',
    },
    skills: {
      getSkill: async () => null,
      listSkills: async () => [],
      matchSkillsForQuery: async () => [],
    },
    artifacts: {
      publishSessionArtifact: async (p) => ({
        kind: 'file',
        name: p.filename,
        url: `/api/v1/sessions/${p.sessionId}/files/${p.filename}`,
      }),
    },
    llm: {
      getDefaultModelId: () => 'test/model',
      createChatModel: () => sharedModel,
    },
    mcp: {
      getSystemTools: async () => [],
      loadCustomTools: async () => [],
      executeToolCall: async () => ({}),
    },
    checkpointer: {
      getSaver: async () => saver,
    },
    sandbox: {
      runCommand: async ({ code }) => ({
        textOutput: options?.sandboxImpl
          ? await options.sandboxImpl(code)
          : JSON.stringify({ success: true, result: 42 }),
        artifacts: [],
      }),
    },
    services: {
      getService: async () => null,
    },
    outboundGuard: {
      assertSafeUrl: async (u) => new URL(u),
    },
    config: DEFAULT_AGENT_RUNTIME_CONFIG,
  };

  return { ports, saver };
}

describe('Idiomatic LangChain humanInTheLoopMiddleware & tool-envelope integration', () => {
  it('pauses SSE cleanly on approval_required and executes tool when resumed with approve', async () => {
    let executedCode: string | null = null;
    const sharedSaver = new MemorySaver();

    const { ports: turn1Ports } = createTestPorts(
      [
        new AIMessage({
          content: '',
          tool_calls: [{ id: 'call_1', name: 'run_python_sandbox', args: { code: 'print(42)' } }],
        }),
        new AIMessage({ content: 'The result is 42.' }),
      ],
      {
        sharedSaver,
        sandboxImpl: async (code) => {
          executedCode = code;
          return JSON.stringify({ success: true, result: 42 });
        },
      }
    );

    const turn1Events: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_test_1',
        approval_mode: 'side_effects',
        messages: [{ role: 'user', content: 'Run python' }],
      },
      'alice',
      undefined,
      turn1Ports
    )) {
      turn1Events.push(ev);
    }

    const approval1 = turn1Events.find((e) => e.step === 'approval_required');
    assert.equal(executedCode, null);
    assert.ok(turn1Events.some((e) => e.step === 'action' && e.tool === 'run_python_sandbox'));
    assert.ok(approval1 && approval1.step === 'approval_required');
    assert.equal(turn1Events[turn1Events.length - 1].step, 'done');

    const { ports: resumePorts } = createTestPorts(
      [new AIMessage({ content: 'The result is 42.' })],
      {
        sharedSaver,
        sandboxImpl: async (code) => {
          executedCode = code;
          return JSON.stringify({ success: true, result: 42 });
        },
      }
    );

    const resumeEvents: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_test_1',
        approval_mode: 'side_effects',
        messages: [],
        resume: {
          approval_id: approval1.approval_id,
          tool: approval1.tool,
          approved: true,
          note: 'Approved by test',
        },
      },
      'alice',
      undefined,
      resumePorts
    )) {
      resumeEvents.push(ev);
    }

    assert.equal(executedCode, 'print(42)');
    assert.ok(resumeEvents.some((e) => e.step === 'approval_resolved' && e.approved === true));
    assert.ok(
      resumeEvents.some((e) => e.step === 'observation' && e.tool === 'run_python_sandbox')
    );
    assert.ok(resumeEvents.some((e) => e.step === 'answer' && e.delta?.includes('42')));
  });

  it('short-circuits tool execution with rejected_by_user when HITL resume decision is reject', async () => {
    let executed = false;
    const sharedSaver = new MemorySaver();

    const { ports: turn1Ports } = createTestPorts(
      [
        new AIMessage({
          content: '',
          tool_calls: [{ id: 'call_2', name: 'run_linux_sandbox', args: { command: 'rm -rf /' } }],
        }),
        new AIMessage({ content: 'Command was blocked by user.' }),
      ],
      {
        sharedSaver,
        sandboxImpl: async () => {
          executed = true;
          return 'should not run';
        },
      }
    );

    const turn1Events: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_test_2',
        approval_mode: 'side_effects',
        messages: [{ role: 'user', content: 'Run bash' }],
      },
      'alice',
      undefined,
      turn1Ports
    )) {
      turn1Events.push(ev);
    }

    const approval2 = turn1Events.find((e) => e.step === 'approval_required');
    assert.ok(approval2 && approval2.step === 'approval_required');

    const { ports: resumePorts } = createTestPorts(
      [new AIMessage({ content: 'Command was blocked by user.' })],
      {
        sharedSaver,
        sandboxImpl: async () => {
          executed = true;
          return 'should not run';
        },
      }
    );

    const resumeEvents: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_test_2',
        approval_mode: 'side_effects',
        messages: [],
        resume: {
          approval_id: approval2.approval_id,
          tool: approval2.tool,
          approved: false,
          note: 'Blocked unsafe command',
        },
      },
      'alice',
      undefined,
      resumePorts
    )) {
      resumeEvents.push(ev);
    }

    assert.equal(executed, false);
    const obs = resumeEvents.find((e) => e.step === 'observation');
    assert.ok(obs);
    assert.ok(JSON.stringify(obs.output).includes('rejected_by_user'));
  });

  it('dispatches read-only local tools without HITL prompt when approvalMode is side_effects', async () => {
    registerToolProvider('readonly_mock', () => [
      {
        name: 'catalog_search',
        domain: 'search',
        requiresApproval: false,
        description: 'Search catalog',
        parameters: { type: 'object', properties: { query: { type: 'string' } } },
        execute: async ({ query }) => JSON.stringify({ query, results: [] }),
      },
    ]);

    try {
      const { ports } = createTestPorts([
        new AIMessage({
          content: '',
          tool_calls: [{ id: 'call_3', name: 'catalog_search', args: { query: 'next.js' } }],
        }),
        new AIMessage({ content: 'No results.' }),
      ]);

      const events: AgentEvent[] = [];
      for await (const ev of streamAgentChat(
        {
          session_id: 'sess_test_3',
          approval_mode: 'side_effects',
          messages: [{ role: 'user', content: 'Search next.js' }],
        },
        'alice',
        undefined,
        ports
      )) {
        events.push(ev);
      }

      assert.equal(
        events.some((e) => e.step === 'approval_required'),
        false
      );
      assert.equal(
        events.some((e) => e.step === 'observation' && e.tool === 'catalog_search'),
        true
      );
      assert.ok(events.some((e) => e.step === 'answer' && e.delta?.includes('No results')));
    } finally {
      unregisterToolProvider('readonly_mock');
    }
  });
});
