import type { ArtifactRef } from '../../shared';
import { sanitizeFilename } from '../../system/http/validation';
import { runLinuxSandbox, runPythonSandbox, syncFileToSandbox } from '../../system/sandbox/runner';
import { resolveAgentRuntimePorts } from '../ports';
import type {
  AgentToolDefinition,
  BuildSessionToolsOptions,
  ToolContext,
  ToolExecutionEnvelope,
} from './types';

function extractSandboxArtifactsFromOutput(text: string): ArtifactRef[] {
  const artifacts: ArtifactRef[] = [];
  const seenUrls = new Set<string>();

  const chartRegex =
    /(?:\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/([a-zA-Z0-9_\-.]+\.png)(?:\?[^\s)"'`\]]+)?|\/charts\/(?:[a-zA-Z0-9_-]+\/)?([a-zA-Z0-9_\-.]+\.png))/gi;
  for (const match of text.matchAll(chartRegex)) {
    const url = match[0];
    const name = match[1] || match[2] || 'chart.png';
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      artifacts.push({ kind: 'chart', name, url, mimeType: 'image/png' });
    }
  }

  const savedRegex = /\[FILE_SAVED:\s*([^|\]]+?)\s*\|\s*([^\]]+?)\]/gi;
  for (const match of text.matchAll(savedRegex)) {
    const name = match[1].trim();
    const url = match[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      artifacts.push({
        kind: name.toLowerCase().endsWith('.png') ? 'chart' : 'file',
        name,
        url,
      });
    }
  }

  return artifacts;
}

export function buildSandboxTools(
  ctx: ToolContext,
  options?: BuildSessionToolsOptions
): AgentToolDefinition[] {
  const { sessionId: sid, userId: uid } = ctx;
  const { files } = resolveAgentRuntimePorts(options?.ports);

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
        const output = await runLinuxSandbox(sid, targetCode, uid, targetRuntime, options?.signal);
        const artifacts =
          typeof output === 'string' ? extractSandboxArtifactsFromOutput(output) : [];
        if (artifacts.length > 0 && typeof output === 'string') {
          return { __envelope: true, llmText: output, artifacts };
        }
        return output;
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
        const output = await runPythonSandbox(sid, String(code || ''), uid, options?.signal);
        const artifacts =
          typeof output === 'string' ? extractSandboxArtifactsFromOutput(output) : [];
        if (artifacts.length > 0 && typeof output === 'string') {
          return { __envelope: true, llmText: output, artifacts };
        }
        return output;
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
        await files.saveFile({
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
        return {
          __envelope: true,
          llmText: `[FILE_SAVED: ${cleanName} | ${downloadUrl}]\nFile "${cleanName}" (${textContent.length} characters) successfully saved to session storage & sandbox workspace. Download URL: ${downloadUrl}`,
          artifacts: [
            {
              kind: 'file',
              name: cleanName,
              url: downloadUrl,
            },
          ],
        };
      },
    },
  ];
}
