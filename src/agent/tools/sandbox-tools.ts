import { sanitizeFilename, type ArtifactRef } from '../../shared';
import type { AgentRuntimePorts } from '../ports';
import type {
  AgentToolDefinition,
  BuildSessionToolsOptions,
  ToolContext,
  ToolExecutionEnvelope,
} from './types';

export function buildSandboxTools(
  ctx: ToolContext,
  ports: Pick<AgentRuntimePorts, 'sandbox' | 'artifacts'>,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  const { sessionId: sid, userId: uid } = ctx;
  const { sandbox, artifacts } = ports;

  return [
    {
      name: 'run_linux_sandbox',
      domain: 'sandbox',
      requiresApproval: true,
      description:
        'Executes Linux bash commands or Python 3 scripts inside an isolated, network-disabled, per-account Linux container with `/workspace` mounted.',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description:
              'Bash command/script (for runtime="bash") or Python 3 code (for runtime="python") to run inside /workspace.',
          },
          runtime: {
            type: 'string',
            enum: ['bash', 'python'],
            description: 'Execution runtime ("bash" default, or "python").',
          },
        },
        required: ['command'],
      },
      execute: async ({ command, code, runtime }): Promise<ToolExecutionEnvelope | string> => {
        const targetCode = String(command || code || '');
        const targetRuntime =
          String(runtime || '')
            .trim()
            .toLowerCase() === 'python'
            ? 'python'
            : 'bash';
        const res = await sandbox.runCommand({
          sessionId: sid,
          userId: uid,
          runtime: targetRuntime,
          code: targetCode,
          signal: options?.signal,
        });
        if (res.artifacts.length > 0) {
          return { __envelope: true, llmText: res.textOutput, artifacts: res.artifacts };
        }
        return res.textOutput;
      },
    },
    {
      name: 'run_python_sandbox',
      domain: 'sandbox',
      requiresApproval: true,
      description:
        'Executes Python 3 code in an isolated, per-account Linux container workspace for quantitative data analysis, statistics, and chart generation (`np`, `pd`, `plt`, `math`, `statistics`).',
      parameters: {
        type: 'object',
        properties: {
          code: {
            type: 'string',
            description: 'Valid Python 3 code to execute.',
          },
        },
        required: ['code'],
      },
      execute: async ({ code }): Promise<ToolExecutionEnvelope | string> => {
        const res = await sandbox.runCommand({
          sessionId: sid,
          userId: uid,
          runtime: 'python',
          code: String(code || ''),
          signal: options?.signal,
        });
        if (res.artifacts.length > 0) {
          return { __envelope: true, llmText: res.textOutput, artifacts: res.artifacts };
        }
        return res.textOutput;
      },
    },
    {
      name: 'save_session_file',
      domain: 'sandbox',
      requiresApproval: false,
      description:
        'Saves a custom text, markdown, CSV, or JSON file to the current session storage (persisted in database/object storage and synced to the isolated sandbox workspace). Rendered with a direct download button in chat.',
      parameters: {
        type: 'object',
        properties: {
          filename: {
            type: 'string',
            description:
              'Name of the file with extension, e.g. "strategy_report.md" or "custom_data.csv".',
          },
          content: {
            type: 'string',
            description: 'Full text or CSV content of the file.',
          },
          summary: {
            type: 'string',
            description: 'Brief description of the file contents.',
          },
        },
        required: ['filename', 'content'],
      },
      execute: async ({ filename, content, summary }): Promise<ToolExecutionEnvelope | string> => {
        const cleanName = sanitizeFilename(String(filename || 'file.txt'));
        if (!cleanName) {
          return JSON.stringify({ error: 'Invalid filename: path segments or dotfiles rejected.' });
        }
        const ext = cleanName.split('.').pop()?.toLowerCase();
        const ftype: 'csv' | 'json' | 'txt' | 'other' =
          ext === 'csv'
            ? 'csv'
            : ext === 'json'
              ? 'json'
              : ext === 'txt' || ext === 'md'
                ? 'txt'
                : 'other';
        const textContent = String(content || '');
        const ref: ArtifactRef = await artifacts.publishSessionArtifact({
          sessionId: sid,
          userId: uid,
          filename: cleanName,
          content: textContent,
          fileType: ftype,
          summary: summary || `File ${cleanName}`,
          syncToSandbox: true,
        });
        return {
          __envelope: true,
          llmText: `[FILE_SAVED: ${cleanName} | ${ref.url}]\nFile "${cleanName}" (${textContent.length} characters) successfully saved to session storage & sandbox workspace. Download URL: ${ref.url}`,
          artifacts: [ref],
        };
      },
    },
  ];
}
