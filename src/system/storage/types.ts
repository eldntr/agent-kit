export type StorageProviderName = 'mongo' | 'local' | 's3';

export interface BlobStorageAdapter {
  readonly provider: StorageProviderName;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
}

export function buildSessionBlobKey(userId: string, sessionId: string, filename: string): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_.\-]/g, '_');
  return `sessions/${clean(userId || 'default')}/${clean(sessionId)}/${clean(filename)}`;
}

export function buildSessionBlobPrefix(userId: string | undefined, sessionId: string): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_.\-]/g, '_');
  if (userId !== undefined) {
    return `sessions/${clean(userId || 'default')}/${clean(sessionId)}/`;
  }
  return `sessions/`;
}
