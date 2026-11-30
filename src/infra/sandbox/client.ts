import { isSafeIdentifier, sanitizeFilename } from '../../shared';
import { appConfig } from '../config/env';
import { ServicesRepository } from '../db/catalog-repo';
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

export interface RemoteSandboxRpcResult {
  textOutput: string;
  charts: Array<{ filename: string; dataBase64: string }>;
  files: Array<{ filename: string; content: string }>;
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

function combineTimeoutSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timerSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timerSignal]) : timerSignal;
}

/**
 * Pure RPC execution against `sandbox-service` returning stdout/stderr plus raw artifact payloads
 * without coupling the RPC transport directly to MongoDB/Blob storage.
 */
export async function execInRemoteSandboxRpc(params: {
  userId?: string;
  sessionId: string;
  runtime: RemoteSandboxRuntime;
  code: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<RemoteSandboxRpcResult> {
  const uid = (params.userId || 'default').trim() || 'default';
  const sid = (params.sessionId || 'ephemeral').trim() || 'ephemeral';
  if (!isSafeIdentifier(uid) || !isSafeIdentifier(sid)) {
    return {
      textOutput: 'Invalid user or session identifier for sandbox execution.',
      charts: [],
      files: [],
    };
  }

  const service = await ServicesRepository.getService('sandbox');
  if (!service) {
    return {
      textOutput: 'Sandbox service is not configured or inactive in the services catalog.',
      charts: [],
      files: [],
    };
  }

  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build' &&
    !appConfig.sandbox.apiToken
  ) {
    return {
      textOutput: 'Sandbox service misconfigured: SANDBOX_API_TOKEN is required in production.',
      charts: [],
      files: [],
    };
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
      return {
        textOutput: `Sandbox service error (HTTP ${res.status}): ${payload.error || res.statusText}`,
        charts: [],
        files: [],
      };
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      textOutput: `Failed to reach remote sandbox service (${service.url}): ${message}`,
      charts: [],
      files: [],
    };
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

  const charts: Array<{ filename: string; dataBase64: string }> = [];
  for (const chart of (payload.artifacts?.charts || []).slice(0, MAX_ARTIFACTS_PER_EXEC)) {
    if (!chart.filename || !chart.data_base64) continue;
    if (Buffer.byteLength(chart.data_base64, 'base64') > MAX_ARTIFACT_BYTES) {
      logger.warn('Skipping chart artifact exceeding 5MB limit', { filename: chart.filename });
      continue;
    }
    const safeBase = sanitizeFilename(chart.filename);
    if (!safeBase) continue;
    const safeName = safeBase.toLowerCase().endsWith('.png')
      ? safeBase
      : `${safeBase.slice(0, 120)}.png`;
    charts.push({ filename: safeName, dataBase64: chart.data_base64 });
  }

  const files: Array<{ filename: string; content: string }> = [];
  for (const file of (payload.artifacts?.files || []).slice(0, MAX_ARTIFACTS_PER_EXEC)) {
    if (!file.filename || typeof file.content !== 'string') continue;
    const safeName = sanitizeFilename(file.filename);
    if (!safeName) continue;
    if (Buffer.byteLength(file.content, 'utf8') > MAX_ARTIFACT_BYTES) {
      logger.warn('Skipping file artifact exceeding 5MB limit', { filename: safeName });
      continue;
    }
    files.push({ filename: safeName, content: file.content });
  }

  const textOutput =
    sections.length > 0 ? sections.join('\n\n') : 'Command executed cleanly (no stdout output).';

  return { textOutput, charts, files };
}

export async function execInRemoteSandbox(params: {
  userId?: string;
  sessionId: string;
  runtime: RemoteSandboxRuntime;
  code: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const res = await execInRemoteSandboxRpc(params);
  return res.textOutput;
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
