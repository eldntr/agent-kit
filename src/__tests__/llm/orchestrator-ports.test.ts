import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type OpenAI from 'openai';
import { BlockAccumulator } from '../../agent/orchestrator/block-accumulator';
import { buildSystemPromptSection } from '../../agent/context/prompt-builder';
import { executeToolBatch } from '../../agent/orchestrator/tool-executor';
import { DEFAULT_AGENT_RUNTIME_CONFIG, type AgentRuntimePorts } from '../../agent/ports';
import { isToolExecutionEnvelope, type AgentToolDefinition } from '../../agent/tools';
import { buildMemoryTools } from '../../agent/tools/memory-tools';
import { buildTodoTools } from '../../agent/tools/todo-tools';
import type { AgentEvent } from '../../agent/types';

function createInMemoryPorts(): {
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
      streamCompletion: async () => {
        throw new Error('Unused in unit test');
      },
    },
    mcp: {
      getSystemTools: async () => [],
      loadCustomTools: async () => [],
      executeToolCall: async () => ({}),
    },
    approval: {
      createPendingApproval: () => ({
        approvalId: 'apr_test',
        promise: Promise.resolve({ approved: true }),
      }),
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
      sessionMemory: ['Current ticket is #42'],
      userId: 'alice',
      attachmentContextNote: '',
      latestUserText: 'please run @deep_research',
      ports,
    });

    assert.equal(res.basePrompt, 'You are an injected test assistant.');
    assert.equal(res.hasMatchedSkills, true);
    assert.ok(res.contextBlocks.some((b) => b.includes('Prefers concise markdown tables')));
    assert.ok(
      res.contextBlocks.some((b) => b.includes('DEEP RESEARCH') || b.includes('deep_research'))
    );
  });

  it('returns typed ToolExecutionEnvelope from todo/memory tools and unwraps cleanly in executeToolBatch', async () => {
    const { ports, savedTodos } = createInMemoryPorts();
    const todoTools = buildTodoTools({ sessionId: 'sess_di_1', userId: 'alice', depth: 0 }, ports);
    const memoryTools = buildMemoryTools(
      { sessionId: 'sess_di_1', userId: 'alice', depth: 0 },
      ports
    );

    const localToolMap = new Map<string, AgentToolDefinition>([
      ...todoTools.map((t) => [t.name, t] as const),
      ...memoryTools.map((t) => [t.name, t] as const),
      [
        'chart_tool',
        {
          name: 'chart_tool',
          description: 'Returns envelope with chart artifact',
          parameters: {},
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
        },
      ],
    ]);

    const directResult = await todoTools[0].execute({
      action: 'set',
      todos: [{ id: '1', task: 'Step one', status: 'in_progress' }],
    });
    assert.equal(isToolExecutionEnvelope(directResult), true);
    assert.equal(savedTodos.length, 1);

    const accumulator = new BlockAccumulator();
    const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
    const events: AgentEvent[] = [];

    for await (const ev of executeToolBatch({
      toolCalls: [
        {
          id: 'c1',
          name: 'remember_in_session',
          arguments: '{"fact":"Target SLA is 99.9%"}',
        },
        {
          id: 'c2',
          name: 'chart_tool',
          arguments: '{}',
        },
      ],
      currentDomain: 'memory',
      sessionId: 'sess_di_1',
      effUserId: 'alice',
      approvalMode: 'off',
      builtInToolOverrides: {},
      localToolMap,
      mcpToolMap: new Map(),
      accumulator,
      llmMessages,
      ports,
    })) {
      events.push(ev);
    }

    assert.ok(events.some((e) => e.step === 'memory' && e.memory?.includes('Target SLA is 99.9%')));
    assert.ok(events.some((e) => e.step === 'artifact' && e.artifacts?.[0]?.name === 'perf.png'));
    assert.equal(accumulator.collectedArtifacts.length, 1);
    assert.equal(accumulator.collectedArtifacts[0].kind, 'chart');
  });
});
