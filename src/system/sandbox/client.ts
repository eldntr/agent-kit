import { appConfig } from '../config/env';
import { ServicesRepository } from '../db/catalog-repo';
import { SessionFilesRepository } from '../db/chat-repo';
import { isSafeIdentifier, sanitizeFilename } from '../http/validation';
import { logger } from '../observability/logger';

export type RemoteSandboxRuntime = 'bash' | 'python';

const MAX_ARTIFACTS_PER_EXEC = 10;
const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024;

interface RemoteChartArtifact {
  filename?: string;
  data_base64?: string;
}

interface RemoteFileArtifact {
  filename?: string;
  content?: string;
}

interface RemoteExecResponse {
  ok?: boolean;
  exit_code?: number;
  timed_out?: boolean;
  stdout?: string;
  stderr?: string;
  duration_ms?: number;
  error?: string;
  artifacts?: {
    charts?: RemoteChartArtifact[];
    files?: RemoteFileArtifact[];
  };
}

function buildSandboxHeaders(contentTypeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (contentTypeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (appConfig.sandbox.apiToken) {
    headers.Authorization = `Bearer ${appConfig.sandbox.apiToken}`;
  }
  return headers;
}

function buildSessionFileUrl(sessionId: string, filename: string, userId: string): string {
  const base = `/api/v1/sessions/${encodeURIComponent(
    sessionId
  )}/files/${encodeURIComponent(filename)}`;
  return userId !== 'default' ? `${base}?user_id=${encodeURIComponent(userId)}` : base;
}

async function persistChartArtifact(
  sessionId: string,
  userId: string,
  chart: RemoteChartArtifact
): Promise<string | null> {
  if (!chart.filename || !chart.data_base64) return null;
  if (Buffer.byteLength(chart.data_base64, 'base64') > MAX_ARTIFACT_BYTES) {
    logger.warn('Skipping chart artifact exceeding 5MB limit', { filename: chart.filename });
    return null;
  }
  const safeBase = sanitizeFilename(chart.filename);
  if (!safeBase) return null;
  const safeName = safeBase.toLowerCase().endsWith('.png')
    ? safeBase
    : `${safeBase.slice(0, 120)}.png`;

  const saved = await SessionFilesRepository.saveFile({
    sessionId,
    userId,
    filename: safeName,
    content: chart.data_base64,
    encoding: 'base64',
    fileType: 'png',
    summary: 'Generated chart artifact',
  });

  return buildSessionFileUrl(sessionId, saved.filename, userId);
}

function combineTimeoutSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timerSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timerSignal]) : timerSignal;
}

/**
 * Executes bash or Python inside an isolated per-account container via sandbox-service.
 */
export async function execInRemoteSandbox(params: {
  userId?: string;
  sessionId: string;
  runtime: RemoteSandboxRuntime;
  code: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const uid = (params.userId || 'default').trim() || 'default';
  const sid = (params.sessionId || 'ephemeral').trim() || 'ephemeral';
  if (!isSafeIdentifier(uid) || !isSafeIdentifier(sid)) {
    return 'Invalid user or session identifier for sandbox execution.';
  }

  const service = await ServicesRepository.getService('sandbox');
  if (!service) {
    return 'Sandbox service is not configured or inactive in the services catalog.';
  }

  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build' &&
    !appConfig.sandbox.apiToken
  ) {
    return 'Sandbox service misconfigured: SANDBOX_API_TOKEN is required in production.';
  }

  const effTimeoutMs = params.timeoutMs ?? service.timeout_ms ?? appConfig.sandbox.timeoutMs;
  const endpoint = `${service.url}/api/v1/accounts/${encodeURIComponent(
    uid
  )}/sessions/${encodeURIComponent(sid)}/exec`;

  let payload: RemoteExecResponse;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildSandboxHeaders(true),
      body: JSON.stringify({
        runtime: params.runtime,
        code: params.code,
        timeout_ms: effTimeoutMs,
      }),
      signal: combineTimeoutSignal(effTimeoutMs + 5000, params.signal),
    });

    payload = (await res.json().catch(() => ({}))) as RemoteExecResponse;
    if (!res.ok) {
      return `Sandbox service error (HTTP ${res.status}): ${payload.error || res.statusText}`;
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return `Failed to reach remote sandbox service (${service.url}): ${message}`;
  }

  const sections: string[] = [];
  if (typeof payload.stdout === 'string' && payload.stdout.trim()) {
    sections.push(payload.stdout.trim());
  }
  if (typeof payload.stderr === 'string' && payload.stderr.trim()) {
    sections.push(`[stderr]\n${payload.stderr.trim()}`);
  }
  if (payload.timed_out) {
    sections.push(`[Execution timed out after ${effTimeoutMs / 1000}s]`);
  } else if (typeof payload.exit_code === 'number' && payload.exit_code !== 0) {
    sections.push(`[Exit code: ${payload.exit_code}]`);
  }

  const chartNotices: string[] = [];
  for (const chart of (payload.artifacts?.charts || []).slice(0, MAX_ARTIFACTS_PER_EXEC)) {
    try {
      const chartUrl = await persistChartArtifact(sid, uid, chart);
      if (chartUrl) {
        chartNotices.push(`[CHART_GENERATED: ${chartUrl}]`);
      }
    } catch (err) {
      logger.warn('Failed to persist chart artifact', { sessionId: sid, err });
    }
  }
  if (chartNotices.length > 0) {
    sections.push(chartNotices.join('\n'));
  }

  const fileNotices: string[] = [];
  for (const file of (payload.artifacts?.files || []).slice(0, MAX_ARTIFACTS_PER_EXEC)) {
    if (!file.filename || typeof file.content !== 'string') continue;
    const safeName = sanitizeFilename(file.filename);
    if (!safeName) continue;
    if (Buffer.byteLength(file.content, 'utf8') > MAX_ARTIFACT_BYTES) {
      logger.warn('Skipping file artifact exceeding 5MB limit', { filename: safeName });
      continue;
    }
    try {
      const saved = await SessionFilesRepository.saveFile({
        sessionId: sid,
        userId: uid,
        filename: safeName,
        content: file.content,
        summary: `Generated in ${params.runtime} sandbox`,
      });
      const url = buildSessionFileUrl(sid, saved.filename, uid);
      fileNotices.push(`[FILE_SAVED: ${saved.filename} | ${url}]`);
    } catch (err) {
      logger.warn('Failed to persist file artifact', { sessionId: sid, filename: safeName, err });
    }
  }
  if (fileNotices.length > 0) {
    sections.push(fileNotices.join('\n'));
  }

  if (sections.length === 0) {
    return 'Command executed cleanly (no stdout output).';
  }
  return sections.join('\n\n');
}

/**
 * Uploads a dataset/file to the caller's remote per-account sandbox workspace.
 */
export async function uploadFileToRemoteSandbox(params: {
  userId?: string;
  sessionId: string;
  filename: string;
  content: string;
  subdir?: 'data' | '';
}): Promise<void> {
  const uid = (params.userId || 'default').trim() || 'default';
  const sid = (params.sessionId || 'ephemeral').trim() || 'ephemeral';
  const safeFilename = sanitizeFilename(params.filename);
  if (!isSafeIdentifier(uid) || !isSafeIdentifier(sid) || !safeFilename) return;
  const service = await ServicesRepository.getService('sandbox');
  if (!service) return;

  const endpoint = `${service.url}/api/v1/accounts/${encodeURIComponent(
    uid
  )}/sessions/${encodeURIComponent(sid)}/files`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildSandboxHeaders(true),
      body: JSON.stringify({
        filename: safeFilename,
        content: params.content,
        subdir: params.subdir === '' ? '' : 'data',
      }),
      signal: AbortSignal.timeout(Math.min(service.timeout_ms, 8000)),
    });
    if (!res.ok) {
      logger.warn('Sandbox file sync HTTP error', {
        status: res.status,
        filename: safeFilename,
        sessionId: sid,
      });
    }
  } catch (err) {
    logger.warn('Sandbox file sync skipped', { filename: safeFilename, sessionId: sid, err });
  }
}

/**
 * Deletes the caller's remote sandbox workspace for a session.
 */
export async function deleteRemoteSessionSandbox(userId: string, sessionId: string): Promise<void> {
  const uid = (userId || 'default').trim() || 'default';
  const sid = (sessionId || '').trim();
  if (!sid || !isSafeIdentifier(uid) || !isSafeIdentifier(sid)) return;

  const service = await ServicesRepository.getService('sandbox');
  if (!service) return;

  const endpoint = `${service.url}/api/v1/accounts/${encodeURIComponent(
    uid
  )}/sessions/${encodeURIComponent(sid)}`;

  try {
    await fetch(endpoint, {
      method: 'DELETE',
      headers: buildSandboxHeaders(false),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    logger.warn('Remote sandbox cleanup failed', { sessionId: sid, err });
  }
}
