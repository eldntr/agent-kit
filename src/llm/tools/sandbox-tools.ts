import { SessionFilesRepository } from '../../system/db/chat-repo';
import { sanitizeFilename } from '../../system/http/validation';
import { runLinuxSandbox, runPythonSandbox, syncFileToSandbox } from '../../system/sandbox/runner';
import type { AgentToolDefinition, BuildSessionToolsOptions, ToolContext } from './types';

export function buildSandboxTools(
  ctx: ToolContext,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  const { sessionId: sid, userId: uid } = ctx;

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
      execute: async ({ command, code, runtime }) => {
        const targetCode = String(command || code || '');
        const targetRuntime =
          String(runtime || '')
            .trim()
            .toLowerCase() === 'python'
            ? 'python'
            : 'bash';
        return runLinuxSandbox(sid, targetCode, uid, targetRuntime, options?.signal);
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
      execute: async ({ code }) => {
        return runPythonSandbox(sid, String(code || ''), uid, options?.signal);
      },
    },
    {
      name: 'save_session_file',
      domain: 'sandbox',
      requiresApproval: false,
      description:
        'Saves a custom text, markdown, CSV, or JSON file to the current session storage (persisted in MongoDB and synced to the isolated sandbox workspace). Rendered with a direct download button in chat.',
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
      execute: async ({ filename, content, summary }) => {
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
        await SessionFilesRepository.saveFile({
          sessionId: sid,
          userId: uid,
          filename: cleanName,
          content: textContent,
          fileType: ftype,
          summary: summary || `File ${cleanName}`,
        });
        await syncFileToSandbox(sid, cleanName, textContent, uid, 'data');
        const basePath = `/api/v1/sessions/${encodeURIComponent(
          sid
        )}/files/${encodeURIComponent(cleanName)}`;
        const downloadUrl =
          uid !== 'default' ? `${basePath}?user_id=${encodeURIComponent(uid)}` : basePath;
        return `[FILE_SAVED: ${cleanName} | ${downloadUrl}]\nFile "${cleanName}" (${textContent.length} characters) successfully saved to session storage & sandbox workspace. Download URL: ${downloadUrl}`;
      },
    },
  ];
}
