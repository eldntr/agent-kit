import type { AgentRuntimePorts, ArtifactServicePort } from '../../agent/ports';
import { getBuiltInToolsConfig } from '../../infra/config/app-manifest';
import { appConfig } from '../../infra/config/env';
import {
  PromptsRepository,
  ServicesRepository,
  SkillsRepository,
} from '../../infra/db/catalog-repo';
import {
  ChatSessionRepository,
  SessionFilesRepository,
  UserMemoryRepository,
} from '../../infra/db/chat-repo';
import {
  executeMcpToolCall,
  getSystemMcpTools,
  loadMcpToolsFromServers,
} from '../../infra/llm-providers/mcp-client-manager';
import {
  createOpenAIClient,
  createStreamWithRetryAndFallback,
  getDefaultModelId,
} from '../../infra/llm-providers/openai-client';
import { logger } from '../../infra/observability/logger';
import { createPendingApproval } from '../../infra/redis/approval-broker';
import { runLinuxSandboxRpc, syncFileToSandbox } from '../../infra/sandbox/runner';
import { assertSafeOutboundUrl } from '../../infra/security/ssrf';
import type { ArtifactRef } from '../../shared';

function buildSessionFileUrl(sessionId: string, filename: string, userId: string): string {
  const base = `/api/v1/sessions/${encodeURIComponent(
    sessionId
  )}/files/${encodeURIComponent(filename)}`;
  return userId !== 'default' ? `${base}?user_id=${encodeURIComponent(userId)}` : base;
}

function createArtifactServicePort(): ArtifactServicePort {
  return {
    async publishSessionArtifact(params) {
      const effUser = (params.userId || 'default').trim() || 'default';
      const saved = await SessionFilesRepository.saveFile({
        sessionId: params.sessionId,
        userId: effUser,
        filename: params.filename,
        content: params.content,
        encoding: params.encoding,
        fileType: params.fileType,
        summary: params.summary,
      });

      if (params.syncToSandbox && params.encoding !== 'base64') {
        await syncFileToSandbox(
          params.sessionId,
          saved.filename,
          params.content,
          effUser,
          'data'
        ).catch(() => {});
      }

      const url = buildSessionFileUrl(params.sessionId, saved.filename, effUser);
      const isChart = saved.file_type === 'png' || saved.filename.toLowerCase().endsWith('.png');
      return {
        kind: isChart ? 'chart' : 'file',
        name: saved.filename,
        url,
        ...(params.mimeType ? { mimeType: params.mimeType } : {}),
      };
    },
  };
}

/**
 * Composition root wiring the pure `src/agent/` runtime interfaces to concrete `src/infra/` adapters.
 */
export function createDefaultAgentRuntimePorts(): AgentRuntimePorts {
  const artifacts = createArtifactServicePort();

  return {
    sessions: ChatSessionRepository,
    memories: UserMemoryRepository,
    prompts: PromptsRepository,
    skills: SkillsRepository,
    artifacts,
    llm: {
      getDefaultModelId: () => getDefaultModelId(),
      streamCompletion: async (req) => {
        const { client } = createOpenAIClient();
        return createStreamWithRetryAndFallback({
          client,
          primaryModel: req.model,
          fallbackModels: req.fallbackModels ?? appConfig.llm.fallbackModels,
          messages: req.messages,
          tools: req.tools,
          temperature: req.temperature ?? appConfig.agent.defaultTemperature,
          maxRetries: req.maxRetries ?? appConfig.llm.maxRetries,
          baseDelayMs: req.baseDelayMs ?? appConfig.llm.retryBaseDelayMs,
          signal: req.signal,
          onStatus: req.onStatus,
        });
      },
      completeOnce: async (req) => {
        const { client } = createOpenAIClient();
        const res = await client.chat.completions.create(
          {
            model: req.model,
            messages: req.messages,
            temperature: req.temperature ?? 0.1,
            max_tokens: req.maxTokens ?? 700,
          },
          req.signal ? { signal: req.signal } : undefined
        );
        return (res.choices?.[0]?.message?.content || '').trim();
      },
    },
    mcp: {
      getSystemTools: () => getSystemMcpTools(),
      loadCustomTools: (servers) => loadMcpToolsFromServers(servers),
      executeToolCall: (entry, args, signal) => executeMcpToolCall(entry, args, signal),
    },
    approval: {
      createPendingApproval,
    },
    sandbox: {
      async runCommand({ sessionId, userId, runtime, code, signal }) {
        const rpc = await runLinuxSandboxRpc(sessionId, code, userId, runtime, signal);
        const sections = [rpc.textOutput];
        const artifactsList: ArtifactRef[] = [];

        const chartNotices: string[] = [];
        for (const chart of rpc.charts) {
          try {
            const ref = await artifacts.publishSessionArtifact({
              sessionId,
              userId,
              filename: chart.filename,
              content: chart.dataBase64,
              encoding: 'base64',
              fileType: 'png',
              mimeType: 'image/png',
              summary: 'Generated chart artifact',
            });
            artifactsList.push(ref);
            chartNotices.push(`[CHART_GENERATED: ${ref.url}]`);
          } catch (err) {
            logger.warn('Failed to persist sandbox chart artifact', { sessionId, err });
          }
        }
        if (chartNotices.length > 0) {
          sections.push(chartNotices.join('\n'));
        }

        const fileNotices: string[] = [];
        for (const file of rpc.files) {
          try {
            const ref = await artifacts.publishSessionArtifact({
              sessionId,
              userId,
              filename: file.filename,
              content: file.content,
              encoding: 'utf8',
              summary: `Generated in ${runtime} sandbox`,
            });
            artifactsList.push(ref);
            fileNotices.push(`[FILE_SAVED: ${ref.name} | ${ref.url}]`);
          } catch (err) {
            logger.warn('Failed to persist sandbox file artifact', {
              sessionId,
              filename: file.filename,
              err,
            });
          }
        }
        if (fileNotices.length > 0) {
          sections.push(fileNotices.join('\n'));
        }

        return {
          textOutput: sections.join('\n\n'),
          artifacts: artifactsList,
        };
      },
    },
    services: ServicesRepository,
    outboundGuard: {
      assertSafeUrl: (rawUrl) => assertSafeOutboundUrl(rawUrl),
    },
    config: {
      maxIterations: appConfig.agent.maxIterations,
      maxContextMessages: appConfig.agent.maxContextMessages,
      maxContextTokens: appConfig.agent.maxContextTokens,
      compactKeepRecent: appConfig.agent.compactKeepRecent,
      defaultTemperature: appConfig.agent.defaultTemperature,
      defaultApprovalMode: appConfig.agent.defaultApprovalMode,
      approvalPolicy: appConfig.approval,
      maxRetries: appConfig.llm.maxRetries,
      retryBaseDelayMs: appConfig.llm.retryBaseDelayMs,
      fallbackModels: [...appConfig.llm.fallbackModels],
      maxToolOutputChars: appConfig.compactor.maxToolOutputChars,
      tools: getBuiltInToolsConfig(),
    },
    logger: {
      warn: (message, meta) => logger.warn(message, meta),
    },
  };
}
