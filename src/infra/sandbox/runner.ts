import { appConfig } from '../config/env';
import {
  deleteRemoteSessionSandbox,
  execInRemoteSandbox,
  execInRemoteSandboxRpc,
  uploadFileToRemoteSandbox,
  type RemoteSandboxRpcResult,
  type RemoteSandboxRuntime,
} from './client';

export type SandboxRuntime = RemoteSandboxRuntime;
export type { RemoteSandboxRpcResult };

export const SANDBOX_ENGINE = 'remote-linux' as const;

export async function runLinuxSandboxRpc(
  sessionId: string,
  code: string,
  userId = 'default',
  runtime: SandboxRuntime = appConfig.sandbox.defaultRuntime,
  signal?: AbortSignal
): Promise<RemoteSandboxRpcResult> {
  return execInRemoteSandboxRpc({
    userId,
    sessionId,
    runtime,
    code,
    timeoutMs: appConfig.sandbox.timeoutMs,
    signal,
  });
}

export async function runPythonSandboxRpc(
  sessionId: string,
  code: string,
  userId = 'default',
  signal?: AbortSignal
): Promise<RemoteSandboxRpcResult> {
  return execInRemoteSandboxRpc({
    userId,
    sessionId,
    runtime: 'python',
    code,
    timeoutMs: appConfig.sandbox.timeoutMs,
    signal,
  });
}

export async function runLinuxSandbox(
  sessionId: string,
  code: string,
  userId = 'default',
  runtime: SandboxRuntime = appConfig.sandbox.defaultRuntime,
  signal?: AbortSignal
): Promise<string> {
  return execInRemoteSandbox({
    userId,
    sessionId,
    runtime,
    code,
    timeoutMs: appConfig.sandbox.timeoutMs,
    signal,
  });
}

export async function runPythonSandbox(
  sessionId: string,
  code: string,
  userId = 'default',
  signal?: AbortSignal
): Promise<string> {
  return execInRemoteSandbox({
    userId,
    sessionId,
    runtime: 'python',
    code,
    timeoutMs: appConfig.sandbox.timeoutMs,
    signal,
  });
}

export async function syncFileToSandbox(
  sessionId: string,
  filename: string,
  content: string,
  userId = 'default',
  subdir: 'data' | '' = 'data'
): Promise<void> {
  await uploadFileToRemoteSandbox({
    userId,
    sessionId,
    filename,
    content,
    subdir,
  });
}

export async function cleanupSessionSandbox(sessionId: string, userId = 'default'): Promise<void> {
  await deleteRemoteSessionSandbox(userId, sessionId);
}
