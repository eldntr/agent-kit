import { appConfig } from '../../system/config/env';
import { SessionFilesRepository } from '../../system/db/chat-repo';
import { syncFileToSandbox } from '../../system/sandbox/runner';

function buildSessionFileUrl(
  sessionId: string,
  filename: string,
  userId: string
): string {
  const base = `/api/v1/sessions/${encodeURIComponent(
    sessionId
  )}/files/${encodeURIComponent(filename)}`;
  return userId !== 'default'
    ? `${base}?user_id=${encodeURIComponent(userId)}`
    : base;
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
    const sliced = val
      .slice(0, maxArrayItems)
      .map((item) => compactJsonValue(item, depth + 1));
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
 * Helper to detect tabular datasets in tool outputs.
 */
function extractTabularRows(data: any): { rows: any[]; label: string } | null {
  if (!data) return null;
  if (Array.isArray(data) && data.length > 0) {
    return { rows: data, label: 'records' };
  }
  if (typeof data === 'object') {
    const candidateKeys = [
      'records',
      'items',
      'data',
      'rows',
      'results',
      'klines',
      'candles',
      'prices',
      'trades',
      'orderbook',
    ];
    for (const key of candidateKeys) {
      if (Array.isArray(data[key]) && data[key].length > 0) {
        return { rows: data[key], label: key };
      }
    }
  }
  return null;
}

/**
 * Converts an array of objects or arrays into a CSV string.
 */
function formatRowsToCsv(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  const first = rows[0];

  if (Array.isArray(first)) {
    const defaultHeaders = Array.from(
      { length: first.length },
      (_, idx) => `col_${idx + 1}`
    );
    const headers = defaultHeaders.slice(0, first.length);
    const lines = [headers.join(',')];
    for (const row of rows) {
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

  // If array of objects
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

function determineCsvFilename(toolName: string, toolArgs?: any, parsedData?: any): string {
  const sym =
    toolArgs?.symbol ||
    parsedData?.symbol ||
    parsedData?.ticker ||
    parsedData?.coin;
  const tf =
    toolArgs?.timeframe ||
    toolArgs?.interval ||
    parsedData?.timeframe ||
    parsedData?.interval;

  if (sym) {
    const cleanSym = String(sym).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (tf) {
      const cleanTf = String(tf).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      return `${cleanSym}_${cleanTf}.csv`;
    }
    return `${cleanSym}.csv`;
  }

  const safeTool = toolName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
  return `${safeTool}.csv`;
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
  userId = 'default'
): { compactedOutput: any; llmString: string } {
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

  // 1. Auto-Export tabular datasets (like klines/candles/trades) directly to CSV
  if (sessionId && parsed && typeof parsed === 'object') {
    try {
      const tabular = extractTabularRows(parsed);
      if (tabular && tabular.rows.length > 0) {
        const csvContent = formatRowsToCsv(tabular.rows);
        if (csvContent) {
          const csvFilename = determineCsvFilename(toolName, toolArgs, parsed);

          // Persist to MongoDB session_files and remote sandbox workspace asynchronously
          SessionFilesRepository.saveFile({
            sessionId,
            userId: effUser,
            filename: csvFilename,
            content: csvContent,
            fileType: 'csv',
            summary: `Dataset ${csvFilename} auto-exported from ${toolName} (${tabular.rows.length} rows)`,
          }).catch(() => {});
          syncFileToSandbox(
            sessionId,
            csvFilename,
            csvContent,
            effUser,
            'data'
          ).catch(() => {});

          const downloadUrl = buildSessionFileUrl(
            sessionId,
            csvFilename,
            effUser
          );
          savedFileNotice += `\n\n[DATASET EXPORTED TO CSV: "${csvFilename}" (${tabular.rows.length} rows)]\n[FILE_SAVED: ${csvFilename} | ${downloadUrl}]\n(Persisted to session storage & MongoDB. Available in sandbox at data/${csvFilename} or via load_csv("${csvFilename}"))`;
        }
      }
    } catch {
      // ignore tabular export errors
    }
  }

  // 2. Save full raw output to MongoDB session_files and remote sandbox workspace if it's large
  try {
    const rawStr =
      typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);
    if (rawStr && rawStr.length > appConfig.compactor.maxToolOutputChars && sessionId) {
      const safeTool = toolName.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `${safeTool}.json`;

      SessionFilesRepository.saveFile({
        sessionId,
        userId: effUser,
        filename,
        content: rawStr,
        fileType: 'json',
        summary: `Raw output snapshot from tool ${toolName} (${rawStr.length.toLocaleString()} characters)`,
      }).catch(() => {});
      syncFileToSandbox(
        sessionId,
        filename,
        rawStr,
        effUser,
        'data'
      ).catch(() => {});

      const downloadUrl = buildSessionFileUrl(sessionId, filename, effUser);
      savedFileNotice += `\n\n[OFFLOAD NOTICE: Full raw output (${rawStr.length.toLocaleString()} chars) was saved to MongoDB & sandbox data/${filename}. Inspect via sandbox \`data/${filename}\` or download via \`${downloadUrl}\`.]\n[FILE_SAVED: ${filename} | ${downloadUrl}]`;
    }
  } catch {
    // ignore file save errors
  }

  const compacted =
    typeof parsed === 'object' && parsed !== null
      ? compactJsonValue(parsed)
      : parsed;

  let serialized =
    typeof compacted === 'string' ? compacted : JSON.stringify(compacted);

  if (serialized.length > appConfig.compactor.maxToolOutputChars) {
    serialized = `${serialized.slice(
      0,
      appConfig.compactor.maxToolOutputChars
    )}...\n[TRUNCATED: Output exceeded ${appConfig.compactor.maxToolOutputChars} chars limit (${serialized.length.toLocaleString()} chars total).]`;
  }

  return {
    compactedOutput: compacted,
    llmString: `${serialized}${savedFileNotice}`,
  };
}

