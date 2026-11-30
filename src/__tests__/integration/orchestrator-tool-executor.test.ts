import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type OpenAI from 'openai';
import { BlockAccumulator } from '../../agent/orchestrator/block-accumulator';
import { executeToolBatch } from '../../agent/orchestrator/tool-executor';
import { DEFAULT_AGENT_RUNTIME_CONFIG, type AgentRuntimePorts } from '../../agent/ports';
import type { AgentToolDefinition } from '../../agent/tools';
import type { AgentEvent } from '../../agent/types';
import { createPendingApproval, resolvePendingApproval } from '../../infra/redis/approval-broker';

const MOCK_EXECUTOR_PORTS: Pick<
  AgentRuntimePorts,
  'sessions' | 'artifacts' | 'mcp' | 'approval' | 'config'
> = {
  sessions: {
    getSession: async () => null,
    getMessages: async () => [],
    ensureSession: async (sid) => ({ id: sid }),
    updateSession: async () => {},
    updateSessionTitle: async () => {},
    addMessage: async (p) => p,
    updateTodos: async (_sid, todos) => todos,
    addMemoryItem: async (_sid, f) => [f],
    removeMemoryItem: async () => [],
  },
  artifacts: {
    publishSessionArtifact: async (p) => ({
      kind: 'file',
      name: p.filename,
      url: `/api/v1/sessions/${p.sessionId}/files/${p.filename}`,
    }),
  },
  mcp: {
    getSystemTools: async () => [],
    loadCustomTools: async () => [],
    executeToolCall: async () => ({}),
  },
  approval: { createPendingApproval },
  config: DEFAULT_AGENT_RUNTIME_CONFIG,
};

async function collectEvents(
  gen: AsyncGenerator<AgentEvent, void, unknown>
): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const ev of gen) {
    out.push(ev);
  }
  return out;
}

describe('Orchestrator tool-executor integration', () => {
  it('executes local tool when HITL approval is granted, progresses todos, and records observation', async () => {
    let executedWith: Record<string, any> | null = null;
    const localToolMap = new Map<string, AgentToolDefinition>([
      [
        'run_python_sandbox',
        {
          name: 'run_python_sandbox',
          description: 'Mock python tool',
          parameters: {},
          execute: async (args) => {
            executedWith = args;
            return JSON.stringify({ success: true, result: 42 });
          },
        },
      ],
    ]);

    const persistedTodoSnapshots: any[][] = [];
    const accumulator = new BlockAccumulator();
    accumulator.collectedTodos = [
      { id: '1', task: 'Compute answer', status: 'pending' },
      { id: '2', task: 'Summarize', status: 'pending' },
    ];
    const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];

    const events: AgentEvent[] = [];
    const gen = executeToolBatch({
      toolCalls: [{ id: 'call_1', name: 'run_python_sandbox', arguments: '{"code":"print(42)"}' }],
      currentDomain: 'sandbox',
      sessionId: 'sess_test_1',
      effUserId: 'alice',
      approvalMode: 'side_effects',
      builtInToolOverrides: {},
      localToolMap,
      mcpToolMap: new Map(),
      accumulator,
      llmMessages,
      ports: MOCK_EXECUTOR_PORTS,
      persistTodos: async (_sid, todos) => {
        persistedTodoSnapshots.push(todos.map((t) => ({ ...t })));
      },
    });

    for await (const ev of gen) {
      events.push(ev);
      if (ev.step === 'approval_required' && ev.approval_id) {
        const outcome = resolvePendingApproval({
          approvalId: ev.approval_id,
          userId: 'alice',
          approved: true,
          note: 'Approved by test',
        });
        assert.equal(outcome, 'resolved');
      }
    }

    assert.deepEqual(executedWith, { code: 'print(42)' });
    assert.ok(events.some((e) => e.step === 'action' && e.tool === 'run_python_sandbox'));
    assert.ok(events.some((e) => e.step === 'approval_required'));
    assert.ok(events.some((e) => e.step === 'approval_resolved' && e.approved === true));
    assert.ok(events.some((e) => e.step === 'observation' && e.tool === 'run_python_sandbox'));
    assert.equal(accumulator.collectedTodos[0].status, 'completed');
    assert.ok(persistedTodoSnapshots.length >= 2);
    assert.equal(llmMessages.length, 1);
    assert.equal(llmMessages[0].role, 'tool');
  });

  it('short-circuits tool execution with rejected_by_user when HITL approval is denied', async () => {
    let executed = false;
    const localToolMap = new Map<string, AgentToolDefinition>([
      [
        'run_linux_sandbox',
        {
          name: 'run_linux_sandbox',
          description: 'Mock bash tool',
          parameters: {},
          execute: async () => {
            executed = true;
            return 'should not run';
          },
        },
      ],
    ]);

    const accumulator = new BlockAccumulator();
    const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
    const events: AgentEvent[] = [];

    const gen = executeToolBatch({
      toolCalls: [{ id: 'call_2', name: 'run_linux_sandbox', arguments: '{"command":"rm -rf /"}' }],
      currentDomain: 'sandbox',
      sessionId: 'sess_test_2',
      effUserId: 'bob',
      approvalMode: 'side_effects',
      builtInToolOverrides: {},
      localToolMap,
      mcpToolMap: new Map(),
      accumulator,
      llmMessages,
      ports: MOCK_EXECUTOR_PORTS,
    });

    for await (const ev of gen) {
      events.push(ev);
      if (ev.step === 'approval_required' && ev.approval_id) {
        resolvePendingApproval({
          approvalId: ev.approval_id,
          userId: 'bob',
          approved: false,
          note: 'Blocked unsafe command',
        });
      }
    }

    assert.equal(executed, false);
    const obs = events.find((e) => e.step === 'observation');
    assert.ok(obs);
    assert.ok(JSON.stringify(obs.output).includes('rejected_by_user'));
  });

  it('dispatches read-only local tools without HITL prompt when approvalMode is side_effects', async () => {
    const localToolMap = new Map<string, AgentToolDefinition>([
      [
        'serp_search',
        {
          name: 'serp_search',
          description: 'Search',
          parameters: {},
          execute: async ({ query }) => JSON.stringify({ query, results: [] }),
        },
      ],
    ]);

    const accumulator = new BlockAccumulator();
    const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
    const events = await collectEvents(
      executeToolBatch({
        toolCalls: [{ id: 'call_3', name: 'serp_search', arguments: '{"query":"next.js"}' }],
        currentDomain: 'search',
        effUserId: 'default',
        approvalMode: 'side_effects',
        builtInToolOverrides: {},
        localToolMap,
        mcpToolMap: new Map(),
        accumulator,
        llmMessages,
        ports: MOCK_EXECUTOR_PORTS,
      })
    );

    assert.equal(
      events.some((e) => e.step === 'approval_required'),
      false
    );
    assert.equal(
      events.some((e) => e.step === 'observation' && e.tool === 'serp_search'),
      true
    );
    assert.equal(accumulator.collectedTraces.length, 1);
    assert.equal(accumulator.collectedTraces[0].status, 'done');
  });
});
