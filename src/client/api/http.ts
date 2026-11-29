import {
  buildStorageKey,
  DEFAULT_APP_BRANDING,
  normalizeStoragePrefix,
} from '../../shared';

export const API_BASE = '/api/v1';

let activeStoragePrefix = DEFAULT_APP_BRANDING.storagePrefix;

export function setStoragePrefix(prefix: string): void {
  activeStoragePrefix = normalizeStoragePrefix(prefix);
}

export function getUserIdStorageKey(prefix = activeStoragePrefix): string {
  return buildStorageKey(prefix, 'user_id');
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getActiveUserId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    return window.localStorage.getItem(getUserIdStorageKey()) || 'default';
  } catch {
    return 'default';
  }
}

export async function requestJson<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const userId = getActiveUserId();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-User-ID': userId,
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    let message = `HTTP ${response.status}: ${response.statusText}`;
    try {
      const errBody = (await response.json()) as {
        error?: string;
        detail?: string;
        message?: string;
      };
      message = errBody.error || errBody.detail || errBody.message || message;
    } catch {
      // keep default HTTP status message
    }
    throw new ApiError(response.status, message);
  }

  return (await response.json()) as T;
}

export function openEventStream(
  path: string,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  const userId = getActiveUserId();
  return fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-User-ID': userId,
    },
    body: JSON.stringify({ ...body, user_id: userId }),
    signal,
  });
}
