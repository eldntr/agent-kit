import { sanitizeFilename, type ArtifactRef } from '../../shared';
import type { ArtifactServicePort } from '../ports';
import { isToolExecutionEnvelope } from '../tools/types';

export interface CompactorLimits {
  maxArrayItems?: number;
  maxStringFieldLen?: number;
  maxToolOutputChars?: number;
}

const DEFAULT_MAX_ARRAY_ITEMS = 15;
const DEFAULT_MAX_STRING_FIELD_LEN = 400;
const DEFAULT_MAX_TOOL_OUTPUT_CHARS = 4000;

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
 * Recursively compacts large JSON arrays and long strings to stay within the LLM context window.
 */
function compactJsonValue(val: any, limits?: CompactorLimits, depth = 0): any {
  const maxArrayItems = limits?.maxArrayItems ?? DEFAULT_MAX_ARRAY_ITEMS;
  const maxStringFieldLen = limits?.maxStringFieldLen ?? DEFAULT_MAX_STRING_FIELD_LEN;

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
    const sliced = val
      .slice(0, maxArrayItems)
      .map((item) => compactJsonValue(item, limits, depth + 1));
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
    out[k] = compactJsonValue(v, limits, depth + 1);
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
        if (val === null || undefined === val) return '';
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
 * Pure synchronous compaction helper (no network/DB I/O) used directly by unit tests and
 * `compactAndPublishToolOutput`.
 */
export function compactAndGuardToolOutput(
  toolName: string,
  rawOutput: any,
  _sessionId?: string,
  toolArgs?: any,
  _userId = 'default',
  limits?: CompactorLimits
): {
  compactedOutput: any;
  llmString: string;
  offloads: Array<{
    filename: string;
    content: string;
    fileType: 'csv' | 'json';
    mimeType: string;
    summary: string;
    kindLabel: 'csv' | 'snapshot';
    rowCount?: number;
  }>;
} {
  const maxToolOutputChars = limits?.maxToolOutputChars ?? DEFAULT_MAX_TOOL_OUTPUT_CHARS;

  if (isToolExecutionEnvelope(rawOutput)) {
    const compacted = rawOutput.compactedOutput ?? rawOutput.llmText;
    let llmString = rawOutput.llmText;
    if (llmString.length > maxToolOutputChars) {
      llmString = `${llmString.slice(
        0,
        maxToolOutputChars
      )}...\n[TRUNCATED: Output exceeded ${maxToolOutputChars} chars limit (${llmString.length.toLocaleString()} chars total).]`;
    }
    return { compactedOutput: compacted, llmString, offloads: [] };
  }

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

  const offloads: Array<{
    filename: string;
    content: string;
    fileType: 'csv' | 'json';
    mimeType: string;
    summary: string;
    kindLabel: 'csv' | 'snapshot';
    rowCount?: number;
  }> = [];

  if (parsed && typeof parsed === 'object') {
    try {
      const tabular = extractTabularRows(parsed);
      if (tabular && tabular.rows.length > 0) {
        const csvContent = formatRowsToCsv(tabular.rows);
        if (csvContent) {
          const csvFilename = determineCsvFilename(toolName, toolArgs, parsed, tabular.label);
          offloads.push({
            filename: csvFilename,
            content: csvContent,
            fileType: 'csv',
            mimeType: 'text/csv',
            summary: `Dataset ${csvFilename} auto-exported from ${toolName} (${tabular.rows.length} rows)`,
            kindLabel: 'csv',
            rowCount: tabular.rows.length,
          });
        }
      }
    } catch {
      // ignore tabular extraction errors
    }
  }

  try {
    const rawStr = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);
    if (rawStr && rawStr.length > maxToolOutputChars) {
      const safeTool = sanitizeSlugToken(toolName, 80) || 'tool_output';
      const filename = sanitizeFilename(`${safeTool}.json`) || 'tool_output.json';
      offloads.push({
        filename,
        content: rawStr,
        fileType: 'json',
        mimeType: 'application/json',
        summary: `Raw output snapshot from tool ${toolName} (${rawStr.length.toLocaleString()} characters)`,
        kindLabel: 'snapshot',
      });
    }
  } catch {
    // ignore snapshot extraction errors
  }

  const compacted =
    typeof parsed === 'object' && parsed !== null ? compactJsonValue(parsed, limits) : parsed;

  let serialized = typeof compacted === 'string' ? compacted : JSON.stringify(compacted);
  if (serialized.length > maxToolOutputChars) {
    serialized = `${serialized.slice(
      0,
      maxToolOutputChars
    )}...\n[TRUNCATED: Output exceeded ${maxToolOutputChars} chars limit (${serialized.length.toLocaleString()} chars total).]`;
  }

  return {
    compactedOutput: compacted,
    llmString: serialized,
    offloads,
  };
}

/**
 * Compacts tool output and **awaits** persistence of auto-exported CSVs and large JSON snapshots
 * via `ArtifactServicePort` before returning the observation string to the orchestrator.
 */
export async function compactAndPublishToolOutput(params: {
  toolName: string;
  rawOutput: any;
  sessionId?: string;
  userId?: string;
  toolArgs?: any;
  limits?: CompactorLimits;
  artifactsPort?: ArtifactServicePort;
}): Promise<{ compactedOutput: any; llmString: string; artifacts: ArtifactRef[] }> {
  const { toolName, rawOutput, sessionId, toolArgs, limits, artifactsPort } = params;
  const effUser = (params.userId || 'default').trim() || 'default';

  if (isToolExecutionEnvelope(rawOutput)) {
    const envelopeArtifacts = Array.isArray(rawOutput.artifacts) ? rawOutput.artifacts : [];
    const { compactedOutput, llmString } = compactAndGuardToolOutput(
      toolName,
      rawOutput,
      sessionId,
      toolArgs,
      effUser,
      limits
    );
    return { compactedOutput, llmString, artifacts: envelopeArtifacts };
  }

  const { compactedOutput, llmString, offloads } = compactAndGuardToolOutput(
    toolName,
    rawOutput,
    sessionId,
    toolArgs,
    effUser,
    limits
  );

  const artifacts: ArtifactRef[] = [];
  let savedFileNotice = '';

  if (sessionId && artifactsPort && offloads.length > 0) {
    for (const item of offloads) {
      try {
        const ref = await artifactsPort.publishSessionArtifact({
          sessionId,
          userId: effUser,
          filename: item.filename,
          content: item.content,
          fileType: item.fileType,
          mimeType: item.mimeType,
          summary: item.summary,
          syncToSandbox: true,
        });
        artifacts.push(ref);
        if (item.kindLabel === 'csv') {
          savedFileNotice += `\n\n[DATASET EXPORTED TO CSV: "${item.filename}" (${item.rowCount ?? 0} rows)]\n[FILE_SAVED: ${item.filename} | ${ref.url}]\n(Persisted to session storage & sandbox at data/${item.filename})`;
        } else {
          savedFileNotice += `\n\n[OFFLOAD NOTICE: Full raw output (${item.content.length.toLocaleString()} chars) was saved to session storage & sandbox data/${item.filename}. Inspect via sandbox \`data/${item.filename}\` or download via \`${ref.url}\`.]\n[FILE_SAVED: ${item.filename} | ${ref.url}]`;
        }
      } catch {
        // Non-fatal: still return compacted payload to LLM
      }
    }
  }

  return {
    compactedOutput,
    llmString: `${llmString}${savedFileNotice}`,
    artifacts,
  };
}
