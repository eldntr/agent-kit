import type { ArtifactRef } from '../../shared';
import { appConfig } from '../../system/config/env';
import { SessionFilesRepository } from '../../system/db/chat-repo';
import { sanitizeFilename } from '../../system/http/validation';
import { syncFileToSandbox } from '../../system/sandbox/runner';
import type { SessionFileStorePort } from '../ports';
import { isToolExecutionEnvelope } from '../tools/types';

const GENERIC_WRAPPER_KEYS = [
  'records',
  'items',
  'rows',
  'data',
  'results',
  'entries',
  'list',
  'values',
] as const;

const GENERIC_QUALIFIER_KEYS = [
  'dataset',
  'table',
  'resource',
  'entity',
  'name',
  'id',
  'query',
] as const;

const GENERIC_WRAPPER_KEY_SET = new Set<string>(GENERIC_WRAPPER_KEYS);

function buildSessionFileUrl(sessionId: string, filename: string, userId: string): string {
  const base = `/api/v1/sessions/${encodeURIComponent(
    sessionId
  )}/files/${encodeURIComponent(filename)}`;
  return userId !== 'default' ? `${base}?user_id=${encodeURIComponent(userId)}` : base;
}

function isTabularRow(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.length > 0;
  return Object.keys(value).length > 0;
}

function isTabularArray(value: unknown): value is any[] {
  return Array.isArray(value) && value.length > 0 && isTabularRow(value[0]);
}

function sanitizeSlugToken(raw: unknown, maxLen = 40): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

/**
 * Recursively compacts large JSON arrays and long strings so MCP responses
 * stay within the LLM context window.
 */
function compactJsonValue(val: any, depth = 0): any {
  const { maxArrayItems, maxStringFieldLen } = appConfig.compactor;
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    if (val.length > maxStringFieldLen) {
      return `${val.slice(0, maxStringFieldLen)}... [trimmed ${val.length - maxStringFieldLen} chars]`;
    }
    return val;
  }
  if (typeof val !== 'object') return val;

  if (Array.isArray(val)) {
    const total = val.length;
    const sliced = val.slice(0, maxArrayItems).map((item) => compactJsonValue(item, depth + 1));
    if (total > maxArrayItems) {
      sliced.push({
        _truncated_notice: `Showing ${maxArrayItems} of ${total} items to fit LLM context window.`,
      });
    }
    return sliced;
  }

  const out: Record<string, any> = {};
  const entries = Object.entries(val);
  for (const [k, v] of entries.slice(0, 40)) {
    out[k] = compactJsonValue(v, depth + 1);
  }
  if (entries.length > 40) {
    out._truncated_keys = `Showing 40 of ${entries.length} keys.`;
  }
  return out;
}

/**
 * Structurally detects tabular datasets in any tool output without domain-specific key hardcoding.
 */
export function extractTabularRows(data: any): { rows: any[]; label: string } | null {
  if (!data || typeof data !== 'object') return null;

  if (isTabularArray(data)) {
    return { rows: data, label: 'records' };
  }

  for (const key of GENERIC_WRAPPER_KEYS) {
    if (isTabularArray(data[key])) {
      return { rows: data[key], label: key };
    }
  }

  // Domain-agnostic structural fallback: pick the largest non-empty array of tabular rows
  let bestKey = '';
  let bestRows: any[] | null = null;
  for (const [key, val] of Object.entries(data)) {
    if (isTabularArray(val) && (!bestRows || val.length > bestRows.length)) {
      bestKey = key;
      bestRows = val;
    }
  }

  return bestRows ? { rows: bestRows, label: bestKey || 'records' } : null;
}

/**
 * Converts an array of objects or arrays into a CSV string.
 */
function formatRowsToCsv(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  const first = rows[0];

  if (Array.isArray(first)) {
    const defaultHeaders = Array.from({ length: first.length }, (_, idx) => `col_${idx + 1}`);
    const headers = defaultHeaders.slice(0, first.length);
    const lines = [headers.join(',')];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      lines.push(
        row
          .map((v: any) =>
            typeof v === 'string' && (v.includes(',') || v.includes('"') || v.includes('\n'))
              ? `"${v.replace(/"/g, '""')}"`
              : String(v ?? '')
          )
          .join(',')
      );
    }
    return lines.join('\n');
  }

  if (typeof first === 'object' && first !== null) {
    const keys = Array.from(
      new Set(rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))
    );
    const lines = [keys.join(',')];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const vals = keys.map((k) => {
        const val = row[k];
        if (val === null || val === undefined) return '';
        const s = typeof val === 'object' ? JSON.stringify(val) : String(val);
        if (s.includes(',') || s.includes('"') || s.includes('\n')) {
          return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
      });
      lines.push(vals.join(','));
    }
    return lines.join('\n');
  }

  return '';
}

/**
 * Derives a safe, domain-agnostic CSV filename from the tool name and generic metadata keys.
 */
export function determineCsvFilename(
  toolName: string,
  toolArgs?: Record<string, any>,
  parsedData?: Record<string, any>,
  datasetLabel?: string
): string {
  const safeTool = sanitizeSlugToken(toolName, 64) || 'tool_output';

  let qualifier = '';
  for (const key of GENERIC_QUALIFIER_KEYS) {
    const candidate = toolArgs?.[key] ?? parsedData?.[key];
    const clean = sanitizeSlugToken(candidate, 40);
    if (clean) {
      qualifier = clean;
      break;
    }
  }

  if (!qualifier && datasetLabel && !GENERIC_WRAPPER_KEY_SET.has(datasetLabel)) {
    qualifier = sanitizeSlugToken(datasetLabel, 40);
  }

  const rawName =
    qualifier && qualifier !== safeTool ? `${safeTool}_${qualifier}.csv` : `${safeTool}.csv`;
  return sanitizeFilename(rawName) || 'tool_output.csv';
}

/**
 * Compacts tool output for the LLM context window AND persists full raw datasets/JSON
 * to MongoDB `session_files` plus the caller's isolated remote sandbox workspace (`data/`).
 */
export function compactAndGuardToolOutput(
  toolName: string,
  rawOutput: any,
  sessionId?: string,
  toolArgs?: any,
  userId = 'default',
  fileStore: SessionFileStorePort = SessionFilesRepository
): { compactedOutput: any; llmString: string; artifacts: ArtifactRef[] } {
  const artifacts: ArtifactRef[] = [];

  if (isToolExecutionEnvelope(rawOutput)) {
    const envelopeArtifacts = Array.isArray(rawOutput.artifacts) ? rawOutput.artifacts : [];
    const compacted = rawOutput.compactedOutput ?? rawOutput.llmText;
    let llmString = rawOutput.llmText;
    if (llmString.length > appConfig.compactor.maxToolOutputChars) {
      llmString = `${llmString.slice(
        0,
        appConfig.compactor.maxToolOutputChars
      )}...\n[TRUNCATED: Output exceeded ${appConfig.compactor.maxToolOutputChars} chars limit (${llmString.length.toLocaleString()} chars total).]`;
    }
    return {
      compactedOutput: compacted,
      llmString,
      artifacts: envelopeArtifacts,
    };
  }

  let savedFileNotice = '';
  const effUser = (userId || 'default').trim() || 'default';

  let parsed = rawOutput;
  if (typeof rawOutput === 'string') {
    const trimmed = rawOutput.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = rawOutput;
      }
    }
  }

  // 1. Auto-export tabular datasets directly to CSV
  if (sessionId && parsed && typeof parsed === 'object') {
    try {
      const tabular = extractTabularRows(parsed);
      if (tabular && tabular.rows.length > 0) {
        const csvContent = formatRowsToCsv(tabular.rows);
        if (csvContent) {
          const csvFilename = determineCsvFilename(toolName, toolArgs, parsed, tabular.label);

          // Persist to MongoDB session_files and remote sandbox workspace asynchronously
          fileStore
            .saveFile({
              sessionId,
              userId: effUser,
              filename: csvFilename,
              content: csvContent,
              fileType: 'csv',
              summary: `Dataset ${csvFilename} auto-exported from ${toolName} (${tabular.rows.length} rows)`,
            })
            .catch(() => {});
          syncFileToSandbox(sessionId, csvFilename, csvContent, effUser, 'data').catch(() => {});

          const downloadUrl = buildSessionFileUrl(sessionId, csvFilename, effUser);
          artifacts.push({
            kind: 'file',
            name: csvFilename,
            url: downloadUrl,
            mimeType: 'text/csv',
          });
          savedFileNotice += `\n\n[DATASET EXPORTED TO CSV: "${csvFilename}" (${tabular.rows.length} rows)]\n[FILE_SAVED: ${csvFilename} | ${downloadUrl}]\n(Persisted to session storage & MongoDB. Available in sandbox at data/${csvFilename})`;
        }
      }
    } catch {
      // ignore tabular export errors
    }
  }

  // 2. Save full raw output to MongoDB session_files and remote sandbox workspace if large
  try {
    const rawStr = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);
    if (rawStr && rawStr.length > appConfig.compactor.maxToolOutputChars && sessionId) {
      const safeTool = sanitizeSlugToken(toolName, 80) || 'tool_output';
      const filename = sanitizeFilename(`${safeTool}.json`) || 'tool_output.json';

      fileStore
        .saveFile({
          sessionId,
          userId: effUser,
          filename,
          content: rawStr,
          fileType: 'json',
          summary: `Raw output snapshot from tool ${toolName} (${rawStr.length.toLocaleString()} characters)`,
        })
        .catch(() => {});
      syncFileToSandbox(sessionId, filename, rawStr, effUser, 'data').catch(() => {});

      const downloadUrl = buildSessionFileUrl(sessionId, filename, effUser);
      artifacts.push({
        kind: 'file',
        name: filename,
        url: downloadUrl,
        mimeType: 'application/json',
      });
      savedFileNotice += `\n\n[OFFLOAD NOTICE: Full raw output (${rawStr.length.toLocaleString()} chars) was saved to MongoDB & sandbox data/${filename}. Inspect via sandbox \`data/${filename}\` or download via \`${downloadUrl}\`.]\n[FILE_SAVED: ${filename} | ${downloadUrl}]`;
    }
  } catch {
    // ignore file save errors
  }

  const compacted =
    typeof parsed === 'object' && parsed !== null ? compactJsonValue(parsed) : parsed;

  let serialized = typeof compacted === 'string' ? compacted : JSON.stringify(compacted);

  if (serialized.length > appConfig.compactor.maxToolOutputChars) {
    serialized = `${serialized.slice(
      0,
      appConfig.compactor.maxToolOutputChars
    )}...\n[TRUNCATED: Output exceeded ${appConfig.compactor.maxToolOutputChars} chars limit (${serialized.length.toLocaleString()} chars total).]`;
  }

  return {
    compactedOutput: compacted,
    llmString: `${serialized}${savedFileNotice}`,
    artifacts,
  };
}
