import { sanitizeFilename, type ArtifactRef } from '../../shared';
import type { ArtifactServicePort } from '../ports';
import { isToolExecutionEnvelope } from '../tools/types';

export function formatChartMarkdown(artifacts: ReadonlyArray<ArtifactRef>): string {
  return artifacts
    .filter((a) => a.kind === 'chart' && a.url)
    .map((a) => `![${a.name || 'chart'}](${a.url})`)
    .join('\n');
}

export interface CompactorLimits {
  maxToolOutputChars?: number;
}

export interface OffloadArtifact {
  filename: string;
  content: string;
  fileType: 'json' | 'txt';
  mimeType: string;
  summary: string;
}

export type OversizedOutputSummarizer = (params: {
  toolName: string;
  rawText: string;
  artifactPath?: string;
  maxChars: number;
}) => Promise<string>;

const DEFAULT_MAX_TOOL_OUTPUT_CHARS = 4000;

function sanitizeSlugToken(raw: unknown, maxLen = 80): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

/**
 * Builds a traversal-safe artifact filename (`<tool_slug>.json` or `<tool_slug>.txt`).
 */
export function buildArtifactFilename(toolName: string, isJson: boolean): string {
  const safeTool = sanitizeSlugToken(toolName, 80) || 'tool_output';
  const ext = isJson ? 'json' : 'txt';
  return sanitizeFilename(`${safeTool}.${ext}`) || `tool_output.${ext}`;
}

/**
 * Generates a collision-free filename within a session by appending `_2`, `_3`, etc. when needed.
 */
export function deduplicateFilename(filename: string, usedFilenames?: Set<string>): string {
  if (!usedFilenames) return filename;
  if (!usedFilenames.has(filename)) {
    usedFilenames.add(filename);
    return filename;
  }
  const dotIdx = filename.lastIndexOf('.');
  const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const ext = dotIdx > 0 ? filename.slice(dotIdx) : '';
  let counter = 2;
  let candidate = `${base}_${counter}${ext}`;
  while (usedFilenames.has(candidate)) {
    counter += 1;
    candidate = `${base}_${counter}${ext}`;
  }
  usedFilenames.add(candidate);
  return candidate;
}

function safeJsonStringify(val: unknown): string {
  const seen = new WeakSet<object>();
  return (
    JSON.stringify(val, (_key, current) => {
      if (current && typeof current === 'object') {
        if (seen.has(current)) return '[Circular]';
        seen.add(current);
      }
      return current;
    }) ?? ''
  );
}

function isJsonPayload(rawOutput: unknown): boolean {
  if (rawOutput !== null && typeof rawOutput === 'object') return true;
  if (typeof rawOutput !== 'string') return false;
  const trimmed = rawOutput.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object';
  } catch {
    return false;
  }
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}...\n[TRUNCATED: Output exceeded ${maxChars} chars limit (${text.length.toLocaleString()} chars total).]`;
}

/**
 * Guards tool output size for the LLM context window while preparing the full raw output
 * as an artifact offload (`.json` or `.txt`) for sandbox & session storage.
 */
export function compactAndGuardToolOutput(
  toolName: string,
  rawOutput: unknown,
  options?: {
    limits?: CompactorLimits;
    onWarning?: (message: string, error?: unknown) => void;
  }
): {
  compactedOutput: unknown;
  llmString: string;
  offloads: OffloadArtifact[];
  isOversized: boolean;
  rawText: string;
} {
  const maxToolOutputChars = Math.max(
    100,
    options?.limits?.maxToolOutputChars ?? DEFAULT_MAX_TOOL_OUTPUT_CHARS
  );

  if (isToolExecutionEnvelope(rawOutput)) {
    const compacted = rawOutput.compactedOutput ?? rawOutput.llmText;
    const llmString = truncateText(rawOutput.llmText, maxToolOutputChars);
    return {
      compactedOutput: compacted,
      llmString,
      offloads: [],
      isOversized: rawOutput.llmText.length > maxToolOutputChars,
      rawText: rawOutput.llmText,
    };
  }

  let rawStr = '';
  try {
    rawStr = typeof rawOutput === 'string' ? rawOutput : safeJsonStringify(rawOutput);
  } catch (err) {
    options?.onWarning?.(`Failed to serialize output for tool "${toolName}"`, err);
  }

  const offloads: OffloadArtifact[] = [];
  if (rawStr) {
    const isJson = isJsonPayload(rawOutput);
    const filename = buildArtifactFilename(toolName, isJson);
    offloads.push({
      filename,
      content: rawStr,
      fileType: isJson ? 'json' : 'txt',
      mimeType: isJson ? 'application/json' : 'text/plain',
      summary: `Full raw output from tool ${toolName} (${rawStr.length.toLocaleString()} characters)`,
    });
  }

  const isOversized = rawStr.length > maxToolOutputChars;
  const llmString = truncateText(rawStr, maxToolOutputChars);

  return {
    compactedOutput: isOversized ? llmString : rawOutput,
    llmString,
    offloads,
    isOversized,
    rawText: rawStr,
  };
}

/**
 * Persists the full raw tool artifact to session storage & sandbox (`data/<filename>`),
 * optionally delegating oversized output summarization to a secondary model with deterministic fallback.
 */
export async function compactAndPublishToolOutput(params: {
  toolName: string;
  rawOutput: unknown;
  sessionId?: string;
  userId?: string;
  limits?: CompactorLimits;
  artifactsPort?: ArtifactServicePort;
  usedFilenames?: Set<string>;
  summarizeOversized?: OversizedOutputSummarizer;
  onWarning?: (message: string, error?: unknown) => void;
}): Promise<{ compactedOutput: unknown; llmString: string; artifacts: ArtifactRef[] }> {
  const {
    toolName,
    rawOutput,
    sessionId,
    limits,
    artifactsPort,
    usedFilenames,
    summarizeOversized,
    onWarning,
  } = params;
  const effUser = (params.userId || 'default').trim() || 'default';
  const maxChars = Math.max(100, limits?.maxToolOutputChars ?? DEFAULT_MAX_TOOL_OUTPUT_CHARS);

  if (isToolExecutionEnvelope(rawOutput)) {
    const envelopeArtifacts = Array.isArray(rawOutput.artifacts) ? rawOutput.artifacts : [];
    const { compactedOutput, llmString } = compactAndGuardToolOutput(toolName, rawOutput, {
      limits,
      onWarning,
    });
    return { compactedOutput, llmString, artifacts: envelopeArtifacts };
  }

  const { compactedOutput, llmString, offloads, isOversized, rawText } = compactAndGuardToolOutput(
    toolName,
    rawOutput,
    { limits, onWarning }
  );

  const artifacts: ArtifactRef[] = [];
  let savedFileNotice = '';
  let primaryArtifactPath: string | undefined;

  if (sessionId && artifactsPort && offloads.length > 0) {
    for (const item of offloads) {
      const targetFilename = deduplicateFilename(item.filename, usedFilenames);
      try {
        const ref = await artifactsPort.publishSessionArtifact({
          sessionId,
          userId: effUser,
          filename: targetFilename,
          content: item.content,
          fileType: item.fileType,
          mimeType: item.mimeType,
          summary: item.summary,
          syncToSandbox: true,
        });
        artifacts.push(ref);
        primaryArtifactPath ||= `data/${targetFilename}`;
        savedFileNotice += `\n\n[TOOL_OUTPUT_SAVED: data/${targetFilename} (${item.content.length.toLocaleString()} chars)]\n[FILE_SAVED: ${targetFilename} | ${ref.url}]`;
      } catch (err) {
        onWarning?.(`Failed to publish session artifact "${targetFilename}"`, err);
      }
    }
  }

  let finalLlmText = llmString;
  if (isOversized && summarizeOversized) {
    try {
      const summary = (
        await summarizeOversized({
          toolName,
          rawText,
          ...(primaryArtifactPath ? { artifactPath: primaryArtifactPath } : {}),
          maxChars,
        })
      ).trim();
      if (summary) {
        finalLlmText = truncateText(summary, maxChars);
      }
    } catch (err) {
      onWarning?.(`Failed to summarize oversized output for tool "${toolName}"`, err);
    }
  }

  return {
    compactedOutput,
    llmString: `${finalLlmText}${savedFileNotice}`,
    artifacts,
  };
}
