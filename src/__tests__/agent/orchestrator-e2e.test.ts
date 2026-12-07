import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import { MemorySaver } from '@langchain/langgraph';
import { streamAgentChat } from '../../agent/runtime';
import { createLangGraphStreamParser } from '../../agent/runtime/stream-parser';
import { DEFAULT_AGENT_RUNTIME_CONFIG, type AgentRuntimePorts } from '../../agent/ports';
import type { AgentEvent } from '../../agent/types';
import {
  cancelActiveChatTurn,
  getActiveChatTurnCount,
  registerActiveChatTurn,
} from '../../server/use-cases/chat/turn-registry';

interface ScriptTurnSpec {
  content: string;
  reasoningContent?: string;
  responseModelName?: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, any> }>;
  inputTokens?: number;
  outputTokens?: number;
}

class ScriptedE2EChatModel extends BaseChatModel {
  private turnIdx = 0;

  constructor(private readonly turns: ScriptTurnSpec[]) {
    super({});
  }

  _llmType(): string {
    return 'scripted-e2e';
  }

  bindTools(): this {
    return this;
  }

  private buildAiMessage(spec: ScriptTurnSpec): AIMessage {
    return new AIMessage({
      content: spec.content,
      additional_kwargs: spec.reasoningContent ? { reasoning_content: spec.reasoningContent } : {},
      response_metadata: spec.responseModelName ? { model_name: spec.responseModelName } : {},
      tool_calls: (spec.toolCalls || []).map((tc) => ({
        id: tc.id,
        name: tc.name,
        args: tc.args,
      })),
      usage_metadata: {
        input_tokens: spec.inputTokens ?? 50,
        output_tokens: spec.outputTokens ?? 10,
        total_tokens: (spec.inputTokens ?? 50) + (spec.outputTokens ?? 10),
      },
    });
  }

  async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
    const spec = this.turns[Math.min(this.turnIdx, this.turns.length - 1)] ?? { content: 'Done.' };
    this.turnIdx += 1;
    const msg = this.buildAiMessage(spec);
    return { generations: [{ text: spec.content, message: msg }] };
  }

  async *_streamResponseChunks(_messages: BaseMessage[]): AsyncGenerator<ChatGenerationChunk> {
    const spec = this.turns[Math.min(this.turnIdx, this.turns.length - 1)] ?? { content: 'Done.' };
    this.turnIdx += 1;
    yield new ChatGenerationChunk({
      text: spec.content,
      message: new AIMessageChunk({
        content: spec.content,
        additional_kwargs: spec.reasoningContent
          ? { reasoning_content: spec.reasoningContent }
          : {},
        response_metadata: spec.responseModelName ? { model_name: spec.responseModelName } : {},
        tool_calls: (spec.toolCalls || []).map((tc) => ({
          id: tc.id,
          name: tc.name,
          args: tc.args,
        })),
        tool_call_chunks: (spec.toolCalls || []).map((tc, idx) => ({
          id: tc.id,
          name: tc.name,
          args: JSON.stringify(tc.args),
          index: idx,
        })),
        usage_metadata: {
          input_tokens: spec.inputTokens ?? 50,
          output_tokens: spec.outputTokens ?? 10,
          total_tokens: (spec.inputTokens ?? 50) + (spec.outputTokens ?? 10),
        },
      }),
    });
  }
}

function createScriptedE2EPorts(
  turns: ScriptTurnSpec[],
  options?: {
    sharedSaver?: MemorySaver;
    onSandboxRun?: (code: string) => void;
  }
): {
  ports: AgentRuntimePorts;
  persistedMessages: Array<Record<string, any>>;
  publishedArtifacts: Array<{ filename: string; syncToSandbox?: boolean }>;
  mcpCalls: Array<{ name: string; args: Record<string, any> }>;
  saver: MemorySaver;
} {
  const persistedMessages: Array<Record<string, any>> = [];
  const publishedArtifacts: Array<{ filename: string; syncToSandbox?: boolean }> = [];
  const mcpCalls: Array<{ name: string; args: Record<string, any> }> = [];
  const saver = options?.sharedSaver ?? new MemorySaver();
  const sharedModel = new ScriptedE2EChatModel(turns);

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
        await new Promise((r) => setTimeout(r, 10));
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
      createChatModel: () => sharedModel,
    },
    mcp: {
      getSystemTools: async () => [
        {
          prefixedName: 'analytics_query',
          originalName: 'query',
          serverName: 'analytics',
          description: 'Query analytics table',
          inputSchema: { type: 'object', properties: { table: { type: 'string' } } },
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
    checkpointer: {
      getSaver: async () => saver,
    },
    sandbox: {
      runCommand: async ({ code }) => {
        options?.onSandboxRun?.(code);
        return { textOutput: 'Sandbox executed: 42', artifacts: [] };
      },
    },
    services: {
      getService: async () => null,
    },
    outboundGuard: {
      assertSafeUrl: async (u) => new URL(u),
    },
    config: DEFAULT_AGENT_RUNTIME_CONFIG,
  };

  return { ports, persistedMessages, publishedArtifacts, mcpCalls, saver };
}

describe('Idiomatic LangChain E2E, Durable HITL Pause/Resume & Turn Registry', () => {
  it('runs a scripted ReAct loop via createAppAgent + awaited artifact export + stage gate + reasoning', async () => {
    const { ports, persistedMessages, publishedArtifacts, mcpCalls } = createScriptedE2EPorts([
      {
        content: '<think>Query metrics first</think>',
        reasoningContent: 'Checking analytics and ignoring mixed-domain tool.',
        toolCalls: [
          { id: 'tc_1', name: 'analytics_query', args: { table: 'sales' } },
          { id: 'tc_2', name: 'run_python_sandbox', args: { code: 'print(1)' } },
        ],
        inputTokens: 100,
        outputTokens: 20,
      },
      {
        content: 'Exported sales dataset and verified 2 rows.',
        inputTokens: 140,
        outputTokens: 15,
      },
    ]);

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
    assert.equal(
      events.some((e) => e.step === 'action' && e.tool === 'run_python_sandbox'),
      false
    );

    const artifactIdx = events.findIndex((e) => e.step === 'artifact');
    const obsIdx = events.findIndex((e) => e.step === 'observation');
    const answerIdx = events.findIndex((e) => e.step === 'answer');
    assert.ok(artifactIdx !== -1 && obsIdx !== -1 && answerIdx !== -1);
    assert.ok(artifactIdx < obsIdx);
    assert.ok(obsIdx < answerIdx);

    assert.equal(publishedArtifacts.length, 1);
    assert.equal(publishedArtifacts[0].filename, 'analytics_query.json');
    assert.equal(publishedArtifacts[0].syncToSandbox, true);

    assert.ok(events.some((e) => e.step === 'thought' && e.content?.includes('Query metrics')));
    const usageEv = events.find((e) => e.step === 'usage');
    assert.ok(usageEv?.usage);
    assert.equal(usageEv.usage.prompt_tokens, 240);
    assert.equal(usageEv.usage.completion_tokens, 35);

    assert.equal(persistedMessages.length, 2);
    const assistantSaved = persistedMessages[1];
    assert.equal(assistantSaved.role, 'assistant');
    assert.match(assistantSaved.content, /Exported sales dataset/);
    assert.equal(assistantSaved.artifacts?.length, 1);
  });

  it('closes SSE cleanly on HITL interrupt without premature assistant persist, then resumes durably on approve & reject', async () => {
    const sharedSaver = new MemorySaver();
    let sandboxExecutedCount = 0;

    // 1. Turn pauses on run_python_sandbox and exits cleanly (only user message persisted so far)
    const { ports: initialPorts, persistedMessages: turn1Messages } = createScriptedE2EPorts(
      [
        {
          content: '',
          toolCalls: [{ id: 'tc_hitl_1', name: 'run_python_sandbox', args: { code: 'print(42)' } }],
        },
        { content: 'Recovered after server restart: result is 42.' },
      ],
      {
        sharedSaver,
        onSandboxRun: () => {
          sandboxExecutedCount += 1;
        },
      }
    );

    const initialEvents: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_durable_hitl',
        approval_mode: 'side_effects',
        messages: [{ role: 'user', content: 'Run computation' }],
      },
      'alice',
      undefined,
      initialPorts
    )) {
      initialEvents.push(ev);
    }

    const approval1 = initialEvents.find((e) => e.step === 'approval_required');
    assert.equal(sandboxExecutedCount, 0);
    assert.equal(
      initialEvents.some((e) => e.step === 'observation'),
      false
    );
    assert.ok(approval1 && approval1.step === 'approval_required');
    assert.equal(turn1Messages.length, 1); // Only incoming user message; assistant waits for resume
    assert.equal(approval1.tool, 'run_python_sandbox');
    assert.equal(initialEvents[initialEvents.length - 1].step, 'done');

    // 2. Resume durably (approved) via unified streamAgentChat + Command({ resume }) sharing the same checkpointer
    const { ports: recoveredPorts, persistedMessages: recoveredMessages } = createScriptedE2EPorts(
      [{ content: 'Recovered after server restart: result is 42.' }],
      {
        sharedSaver,
        onSandboxRun: () => {
          sandboxExecutedCount += 1;
        },
      }
    );

    const resumedApprovedEvents: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_durable_hitl',
        approval_mode: 'side_effects',
        messages: [],
        resume: {
          approval_id: approval1.approval_id,
          tool: approval1.tool,
          approved: true,
          note: 'Approved post-restart',
        },
      },
      'alice',
      undefined,
      recoveredPorts
    )) {
      resumedApprovedEvents.push(ev);
    }

    assert.equal(sandboxExecutedCount, 1);
    assert.ok(resumedApprovedEvents.some((e) => e.step === 'done'));
    assert.equal(recoveredMessages.length, 1);
    assert.equal(recoveredMessages[0].role, 'assistant');
    assert.match(recoveredMessages[0].content, /Recovered after server restart/);

    // 3. Durable rejection path on a separate interrupted thread
    const rejectSaver = new MemorySaver();
    let rejectedSandboxCount = 0;
    const { ports: rejectInitialPorts } = createScriptedE2EPorts(
      [
        {
          content: '',
          toolCalls: [{ id: 'tc_hitl_2', name: 'run_linux_sandbox', args: { command: 'whoami' } }],
        },
        { content: 'Execution halted per rejection.' },
      ],
      { sharedSaver: rejectSaver }
    );

    const rejectInitEvents: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_durable_reject',
        approval_mode: 'side_effects',
        messages: [{ role: 'user', content: 'Check user' }],
      },
      'alice',
      undefined,
      rejectInitialPorts
    )) {
      rejectInitEvents.push(ev);
    }

    const rejectApproval = rejectInitEvents.find((e) => e.step === 'approval_required');
    assert.ok(rejectApproval && rejectApproval.step === 'approval_required');

    const { ports: rejectRecoveredPorts, persistedMessages: rejectPersisted } =
      createScriptedE2EPorts([{ content: 'Execution halted per rejection.' }], {
        sharedSaver: rejectSaver,
        onSandboxRun: () => {
          rejectedSandboxCount += 1;
        },
      });

    const resumedRejectedEvents: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_durable_reject',
        approval_mode: 'side_effects',
        messages: [],
        resume: {
          approval_id: rejectApproval.approval_id,
          tool: rejectApproval.tool,
          approved: false,
          note: 'Denied post-restart',
        },
      },
      'alice',
      undefined,
      rejectRecoveredPorts
    )) {
      resumedRejectedEvents.push(ev);
    }

    assert.equal(rejectedSandboxCount, 0);
    assert.ok(resumedRejectedEvents.some((e) => e.step === 'done'));
    assert.match(rejectPersisted[0]?.content ?? '', /Execution halted per rejection/);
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

  it('does not mark fallback_used when provider returns a versioned primary model name', async () => {
    const { ports } = createScriptedE2EPorts([
      {
        content: 'Versioned model response.',
        responseModelName: 'gpt-4o-2024-08-06',
      },
    ]);

    const events: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_versioned_model',
        model: 'openai/gpt-4o',
        fallback_models: ['google/gemini-2.0-flash-001'],
        messages: [{ role: 'user', content: 'Hi' }],
      },
      'alice',
      undefined,
      ports
    )) {
      events.push(ev);
    }

    const usageEv = events.find((e) => e.step === 'usage');
    assert.ok(usageEv?.usage);
    assert.equal(usageEv.usage.model, 'gpt-4o-2024-08-06');
    assert.equal(usageEv.usage.fallback_used, false);
  });

  it('emits abort status and done cleanly on mid-stream cancellation without persisting partial assistant turn', async () => {
    const controller = new AbortController();
    const { ports, persistedMessages } = createScriptedE2EPorts([
      {
        content: 'Partial chunk before abort.',
      },
    ]);

    const events: AgentEvent[] = [];
    for await (const ev of streamAgentChat(
      {
        session_id: 'sess_abort_midstream',
        messages: [{ role: 'user', content: 'Start long reply' }],
      },
      'alice',
      controller.signal,
      ports
    )) {
      events.push(ev);
      if (ev.step === 'lg_message' || ev.step === 'answer') {
        controller.abort();
      }
    }

    assert.ok(
      events.some((e) => e.step === 'status' && e.message === 'Stopped by client request.')
    );
    assert.equal(events[events.length - 1]?.step, 'done');
    // Only incoming user message is persisted; aborted assistant turn is skipped.
    assert.equal(persistedMessages.length, 1);
    assert.equal(persistedMessages[0].role, 'user');
  });

  it('filters silent middleware chunks, separates Gemini thought blocks, and supports parseThinkTags: false', () => {
    const parser = createLangGraphStreamParser('thread_p1');

    // Empty / silent chunks are ignored and return a frozen step
    const nostreamStep = parser.parseEntry(
      [
        'messages',
        [new AIMessageChunk({ content: 'Internal summary' }), { tags: ['langsmith:nostream'] }],
      ],
      0
    );
    assert.equal(nostreamStep.events.length, 0);
    assert.equal(Object.isFrozen(nostreamStep), true);

    const summarizationStep = parser.parseEntry(
      [
        'messages',
        [
          new AIMessageChunk({ content: 'Summary text' }),
          { langgraph_node: 'SummarizationMiddleware.before_model' },
        ],
      ],
      0
    );
    assert.equal(summarizationStep.events.length, 0);

    // Gemini `{ thought: true }` stays in `thoughts` and does NOT leak into `answers`
    const geminiStep = parser.parseEntry(
      [
        'messages',
        [
          new AIMessageChunk({
            content: [
              { type: 'text', text: 'Hidden reasoning', thought: true },
              { type: 'text', text: 'Visible reply' },
            ],
          }),
          { langgraph_node: 'model_request' },
        ],
      ],
      1
    );
    assert.deepEqual(geminiStep.thoughts, ['Hidden reasoning']);
    assert.deepEqual(geminiStep.answers, ['Visible reply']);

    // Disabling inline <think> tag parsing leaves literal <think> tags intact in answers
    const rawParser = createLangGraphStreamParser('thread_p2', { parseThinkTags: false });
    const rawStep = rawParser.parseEntry(
      ['messages', [new AIMessageChunk({ content: 'Example: <think>tag</think>' }), {}]],
      1
    );
    assert.deepEqual(rawStep.thoughts, []);
    assert.deepEqual(rawStep.answers, ['Example: <think>tag</think>']);
  });
});
