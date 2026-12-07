import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import { MemorySaver } from '@langchain/langgraph';
import { createAgent } from 'langchain';
import {
  assembleLangChainMessages,
  buildSystemPromptSection,
} from '../../agent/runtime/prompt-builder';
import { createRunTracker, createToolOutputMiddleware } from '../../agent/runtime/middleware';
import { DEFAULT_AGENT_RUNTIME_CONFIG, type AgentRuntimePorts } from '../../agent/ports';
import {
  isToolExecutionEnvelope,
  toLangChainTools,
  type AgentToolDefinition,
} from '../../agent/tools';
import { buildMemoryTools } from '../../agent/tools/memory-tools';
import { buildTodoTools } from '../../agent/tools/todo-tools';
import type { AgentEvent } from '../../agent/types';

class ScriptedPortsChatModel extends BaseChatModel {
  private turnIdx = 0;

  constructor(private readonly responses: AIMessage[]) {
    super({});
  }

  _llmType(): string {
    return 'scripted-ports';
  }

  bindTools(): this {
    return this;
  }

  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const idx = Math.min(this.turnIdx, this.responses.length - 1);
    this.turnIdx += 1;
    const msg = this.responses[idx] ?? new AIMessage(`Handled ${messages.length} msgs`);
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

function createInMemoryPorts(responses: AIMessage[] = []): {
  ports: AgentRuntimePorts;
  savedTodos: any[][];
  sessionMemory: string[];
} {
  const savedTodos: any[][] = [];
  let sessionMemory: string[] = [];

  const ports: AgentRuntimePorts = {
    sessions: {
      getSession: async (sid) => ({
        id: sid,
        user_id: 'alice',
        title: 'Test',
        memory: [...sessionMemory],
        todos: savedTodos[savedTodos.length - 1] ?? [],
      }),
      getMessages: async () => [],
      ensureSession: async (sid) => ({ id: sid, user_id: 'alice', title: 'Test' }),
      updateSession: async () => {},
      updateSessionTitle: async () => {},
      addMessage: async (p) => p,
      updateTodos: async (_sid, todos) => {
        savedTodos.push(todos.map((t) => ({ ...t })));
        return todos;
      },
      addMemoryItem: async (_sid, fact) => {
        sessionMemory = [...sessionMemory, fact];
        return sessionMemory;
      },
      removeMemoryItem: async (_sid, kw) => {
        sessionMemory = sessionMemory.filter((m) => !m.toLowerCase().includes(kw.toLowerCase()));
        return sessionMemory;
      },
    },
    memories: {
      saveMemory: async (p) => ({
        id: 'mem_1',
        user_id: p.userId,
        content: p.content,
        category: p.category || 'general',
        tags: p.tags || [],
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      listMemories: async () => [
        {
          id: 'mem_1',
          user_id: 'alice',
          content: 'Prefers concise markdown tables',
          category: 'preference',
          tags: ['format'],
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ],
      searchMemories: async () => [],
      deleteMemory: async () => 1,
    },
    prompts: {
      getPrompt: async () => 'You are an injected test assistant.',
    },
    skills: {
      getSkill: async () => null,
      listSkills: async () => [],
      matchSkillsForQuery: async () => [
        { name: 'deep_research', title: 'Deep Research', content: 'Verify all sources.' },
      ],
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
      createChatModel: () => new ScriptedPortsChatModel(responses),
    },
    mcp: {
      getSystemTools: async () => [],
      loadCustomTools: async () => [],
      executeToolCall: async () => ({}),
    },
    checkpointer: {
      getSaver: async () => new MemorySaver(),
    },
    sandbox: {
      runCommand: async () => ({ textOutput: 'ok', artifacts: [] }),
    },
    services: {
      getService: async () => null,
    },
    outboundGuard: {
      assertSafeUrl: async (u) => new URL(u),
    },
    config: DEFAULT_AGENT_RUNTIME_CONFIG,
  };

  return { ports, savedTodos, sessionMemory };
}

describe('Orchestrator DI Ports & ToolExecutionEnvelope', () => {
  it('builds system prompt section completely in-memory without touching MongoDB', async () => {
    const { ports } = createInMemoryPorts();
    const res = await buildSystemPromptSection({
      customRules: 'Always answer in Indonesian.',
      sessionMemory: ['Current ticket is #42'],
      userId: 'alice',
      attachmentContextNote: 'report.csv uploaded',
      extraContext: 'Automation trigger context',
      latestUserText: 'please run @deep_research',
      ports,
    });

    assert.equal(res.basePrompt, 'You are an injected test assistant.');
    assert.equal(res.hasMatchedSkills, true);
    assert.ok(
      res.contextBlocks.some((b) => b.includes('<user_rules>') && b.includes('Indonesian'))
    );
    assert.ok(res.contextBlocks.some((b) => b.includes('<session_memory>') && b.includes('#42')));
    assert.ok(
      res.contextBlocks.some(
        (b) => b.includes('<long_term_memory>') && b.includes('Prefers concise markdown tables')
      )
    );
    assert.ok(
      res.contextBlocks.some((b) => b.includes('<attachments>') && b.includes('report.csv'))
    );
    assert.ok(
      res.contextBlocks.some(
        (b) => b.includes('<extra_context>') && b.includes('Automation trigger context')
      )
    );
    assert.ok(
      res.contextBlocks.some(
        (b) =>
          b.includes('<active_skills>') &&
          (b.includes('DEEP RESEARCH') || b.includes('deep_research'))
      )
    );
    assert.equal(
      res.contextBlocks.some((b) => b.includes('INTERLEAVED REASONING')),
      false
    );

    const assembled = assembleLangChainMessages({
      basePrompt: res.basePrompt,
      contextBlocks: res.contextBlocks,
      history: [
        { role: 'assistant', content: 'Previous reply' },
        { role: 'user', content: 'Inspect chart' },
      ],
      imageDataUrls: ['data:image/png;base64,AAAA'],
    });

    assert.ok(assembled.systemPrompt.startsWith('You are an injected test assistant.'));
    assert.equal(assembled.messages.length, 2);
    assert.equal(assembled.messages[0].getType(), 'ai');
    assert.equal(assembled.messages[1].getType(), 'human');
    assert.ok(Array.isArray(assembled.messages[1].content));
  });

  it('returns typed ToolExecutionEnvelope from todo/memory tools and unwraps cleanly via LangChain middleware', async () => {
    const scriptedResponses = [
      new AIMessage({
        content: '',
        tool_calls: [
          {
            id: 'c1',
            name: 'remember_in_session',
            args: { fact: 'Target SLA is 99.9%' },
          },
          {
            id: 'c2',
            name: 'chart_tool',
            args: {},
          },
        ],
      }),
      new AIMessage({ content: 'All done.' }),
    ];

    const { ports, savedTodos } = createInMemoryPorts(scriptedResponses);
    const todoTools = buildTodoTools({ sessionId: 'sess_di_1', userId: 'alice', depth: 0 }, ports);
    const memoryTools = buildMemoryTools(
      { sessionId: 'sess_di_1', userId: 'alice', depth: 0 },
      ports
    );

    const chartTool: AgentToolDefinition = {
      name: 'chart_tool',
      description: 'Returns envelope with chart artifact',
      parameters: { type: 'object', properties: {} },
      execute: async () => ({
        __envelope: true,
        llmText: 'Rendered chart successfully.',
        artifacts: [
          {
            kind: 'chart' as const,
            name: 'perf.png',
            url: '/api/v1/sessions/sess_di_1/files/perf.png',
            mimeType: 'image/png',
          },
        ],
      }),
    };

    const directResult = await todoTools[0].execute({
      action: 'set',
      todos: [{ id: '1', task: 'Step one', status: 'in_progress' }],
    });
    assert.equal(isToolExecutionEnvelope(directResult), true);
    assert.equal(savedTodos.length, 1);

    const tracker = createRunTracker('test/model');
    const { tools } = toLangChainTools({
      localTools: [...todoTools, ...memoryTools, chartTool],
      mcpTools: [],
      ports,
    });

    const model = ports.llm.createChatModel({ model: 'test/model' });
    const agent = createAgent({
      model,
      tools,
      middleware: [
        createToolOutputMiddleware({
          sessionId: 'sess_di_1',
          effUserId: 'alice',
          ports,
          tracker,
        }),
      ],
    });

    await agent.invoke({ messages: [{ role: 'user', content: 'Save memory and render chart' }] });

    const events: AgentEvent[] = [...tracker.eventQueue];
    assert.ok(events.some((e) => e.step === 'memory' && e.memory?.includes('Target SLA is 99.9%')));
    assert.ok(events.some((e) => e.step === 'artifact' && e.artifacts?.[0]?.name === 'perf.png'));
    assert.equal(tracker.artifacts.length, 1);
    assert.equal(tracker.artifacts[0].kind, 'chart');
  });
});
