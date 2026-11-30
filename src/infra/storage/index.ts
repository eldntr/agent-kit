import path from 'node:path';
import { LocalFilesystemStorageAdapter } from './local-adapter';
import { S3CompatibleStorageAdapter } from './s3-adapter';
import type { BlobStorageAdapter, StorageProviderName } from './types';

export { LocalFilesystemStorageAdapter } from './local-adapter';
export { S3CompatibleStorageAdapter, signAwsV4Request } from './s3-adapter';
export {
  buildSessionBlobKey,
  buildSessionBlobPrefix,
  type BlobStorageAdapter,
  type StorageProviderName,
} from './types';

let _cachedAdapter: BlobStorageAdapter | null = null;
let _cachedSignature = '';

export function resolveStorageProviderName(): StorageProviderName {
  const raw = (process.env.STORAGE_PROVIDER || 'mongo').trim().toLowerCase();
  if (raw === 'local' || raw === 's3') return raw;
  return 'mongo';
}

export function getBlobStorageAdapter(
  providerOverride?: StorageProviderName
): BlobStorageAdapter | null {
  const provider = providerOverride ?? resolveStorageProviderName();
  if (provider === 'mongo') return null;

  if (provider === 'local') {
    const dir =
      process.env.STORAGE_LOCAL_DIR?.trim() || path.join(process.cwd(), '.data', 'session-files');
    const sig = `local:${dir}`;
    if (_cachedAdapter && _cachedSignature === sig) return _cachedAdapter;
    _cachedAdapter = new LocalFilesystemStorageAdapter(dir);
    _cachedSignature = sig;
    return _cachedAdapter;
  }

  const endpoint = process.env.STORAGE_S3_ENDPOINT?.trim() || '';
  const bucket = process.env.STORAGE_S3_BUCKET?.trim() || '';
  const region = process.env.STORAGE_S3_REGION?.trim() || 'us-east-1';
  const accessKeyId = process.env.STORAGE_S3_ACCESS_KEY?.trim() || '';
  const secretAccessKey = process.env.STORAGE_S3_SECRET_KEY?.trim() || '';

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'STORAGE_PROVIDER=s3 requires STORAGE_S3_ENDPOINT, STORAGE_S3_BUCKET, STORAGE_S3_ACCESS_KEY, and STORAGE_S3_SECRET_KEY.'
    );
  }

  const sig = `s3:${endpoint}:${bucket}:${region}:${accessKeyId}`;
  if (_cachedAdapter && _cachedSignature === sig) return _cachedAdapter;
  _cachedAdapter = new S3CompatibleStorageAdapter({
    endpoint,
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
  });
  _cachedSignature = sig;
  return _cachedAdapter;
}
