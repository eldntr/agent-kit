import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { streamAgentChat } from '../../agent/orchestrator/orchestrator';
import { DEFAULT_AGENT_RUNTIME_CONFIG, type AgentRuntimePorts } from '../../agent/ports';
import type { AgentEvent } from '../../agent/types';
import {
  cancelActiveChatTurn,
  getActiveChatTurnCount,
  registerActiveChatTurn,
} from '../../server/use-cases/chat/turn-registry';

function createScriptedE2EPorts(): {
  ports: AgentRuntimePorts;
  persistedMessages: Array<Record<string, any>>;
  publishedArtifacts: Array<{ filename: string; syncToSandbox?: boolean }>;
  mcpCalls: Array<{ name: string; args: Record<string, any> }>;
} {
  const persistedMessages: Array<Record<string, any>> = [];
  const publishedArtifacts: Array<{ filename: string; syncToSandbox?: boolean }> = [];
  const mcpCalls: Array<{ name: string; args: Record<string, any> }> = [];
  let llmTurn = 0;

  const ports: AgentRuntimePorts = {
    sessions: {
      getSession: async () => null,
      getMessages: async () => [],
      ensureSession: async (sid) => ({ id: sid, user_id: 'alice', title: 'New chat' }),
      updateSession: async () => {},
      updateSessionTitle: async () => {},
      addMessage: async (msg) => {
        persistedMessages.push(msg);
        return msg;
      },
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
      getPrompt: async () => 'You are a test orchestrator.',
    },
    skills: {
      getSkill: async () => null,
      listSkills: async () => [],
      matchSkillsForQuery: async () => [],
    },
    artifacts: {
      publishSessionArtifact: async (p) => {
        publishedArtifacts.push({ filename: p.filename, syncToSandbox: p.syncToSandbox });
        await new Promise((r) => setTimeout(r, 10)); // Verify await completes BEFORE observation!
        return {
          kind: p.filename.endsWith('.png') ? 'chart' : 'file',
          name: p.filename,
          url: `/api/v1/sessions/${p.sessionId}/files/${p.filename}`,
          mimeType: p.mimeType,
        };
      },
    },
    llm: {
      getDefaultModelId: () => 'test/scripted-model',
      streamCompletion: async () => {
        llmTurn += 1;
        if (llmTurn === 1) {
          async function* turn1() {
            yield {
              choices: [
                {
                  delta: {
                    content: '<think>Query metrics first</think>',
                    tool_calls: [
                      {
                        index: 0,
                        id: 'tc_1',
                        function: { name: 'analytics_query', arguments: '{"table":"sales"}' },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            };
          }
          return { stream: turn1(), modelUsed: 'test/scripted-model', fallbackUsed: false };
        }

        async function* turn2() {
          yield {
            choices: [{ delta: { content: 'Exported sales dataset and verified 2 rows.' } }],
            usage: { prompt_tokens: 140, completion_tokens: 15 },
          };
        }
        return { stream: turn2(), modelUsed: 'test/scripted-model', fallbackUsed: false };
      },
    },
    mcp: {
      getSystemTools: async () => [
        {
          prefixedName: 'analytics_query',
          originalName: 'query',
          serverName: 'analytics',
          description: 'Query analytics table',
          inputSchema: { type: 'object', properties: {} },
          serverConfig: { name: 'analytics', url: 'https://mcp.example.com/sse' },
        },
      ],
      loadCustomTools: async () => [],
      executeToolCall: async (entry, args) => {
        mcpCalls.push({ name: entry.prefixedName, args });
        return {
          table: 'sales',
          rows: [
            { region: 'US', total: 1200 },
            { region: 'EU', total: 950 },
          ],
        };
      },
    },
    approval: {
      createPendingApproval: () => ({
        approvalId: 'apr_unused',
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

  return { ports, persistedMessages, publishedArtifacts, mcpCalls };
}

describe('Pure Orchestrator E2E & Turn Registry', () => {
  it('runs a multi-step scripted ReAct loop purely via AgentRuntimePorts with awaited artifact export', async () => {
    const { ports, persistedMessages, publishedArtifacts, mcpCalls } = createScriptedE2EPorts();
    const events: AgentEvent[] = [];

    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_e2e_1',
        messages: [{ role: 'user', content: 'Analyze sales table' }],
      },
      'alice',
      undefined,
      ports
    )) {
      events.push(ev);
    }

    assert.equal(mcpCalls.length, 1);
    assert.deepEqual(mcpCalls[0], { name: 'analytics_query', args: { table: 'sales' } });

    // Verify artifact was awaited & emitted BEFORE observation and final answer
    const artifactIdx = events.findIndex((e) => e.step === 'artifact');
    const obsIdx = events.findIndex((e) => e.step === 'observation');
    const answerIdx = events.findIndex((e) => e.step === 'answer');
    assert.ok(artifactIdx !== -1 && obsIdx !== -1 && answerIdx !== -1);
    assert.ok(artifactIdx < obsIdx);
    assert.ok(obsIdx < answerIdx);

    assert.equal(publishedArtifacts.length, 1);
    assert.equal(publishedArtifacts[0].filename, 'analytics_query_sales.csv');
    assert.equal(publishedArtifacts[0].syncToSandbox, true);

    assert.equal(persistedMessages.length, 2); // user + assistant
    const assistantSaved = persistedMessages[1];
    assert.equal(assistantSaved.role, 'assistant');
    assert.match(assistantSaved.content, /Exported sales dataset/);
    assert.equal(assistantSaved.artifacts?.length, 1);
  });

  it('tracks active chat turns per user+session and isolates explicit cancellation', () => {
    const cAlice = new AbortController();
    const cBob = new AbortController();

    const regA = registerActiveChatTurn({
      sessionId: 's_shared',
      userId: 'alice',
      controller: cAlice,
    });
    const regB = registerActiveChatTurn({ sessionId: 's_shared', userId: 'bob', controller: cBob });

    assert.ok(getActiveChatTurnCount() >= 2);
    assert.equal(cancelActiveChatTurn('s_shared', 'charlie'), false);
    assert.equal(cAlice.signal.aborted, false);

    assert.equal(cancelActiveChatTurn('s_shared', 'alice'), true);
    assert.equal(cAlice.signal.aborted, true);
    assert.equal(cBob.signal.aborted, false);

    regA.unregister();
    regB.unregister();
  });
});
