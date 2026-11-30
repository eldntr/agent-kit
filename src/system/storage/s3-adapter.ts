import crypto from 'node:crypto';
import type { BlobStorageAdapter } from './types';

export interface S3AdapterConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986Path(rawPath: string): string {
  return rawPath
    .split('/')
    .map((seg) =>
      encodeURIComponent(seg).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
      )
    )
    .join('/');
}

/**
 * Computes AWS Signature Version 4 headers for zero-dependency S3 / R2 / MinIO HTTP requests.
 */
export function signAwsV4Request(params: {
  method: 'GET' | 'PUT' | 'DELETE';
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  body?: Buffer;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const payloadHash = sha256Hex(params.body ?? Buffer.alloc(0));
  const canonicalHeadersMap: Record<string, string> = {
    host: params.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    canonicalHeadersMap['content-type'] = params.contentType;
  }

  const sortedHeaderNames = Object.keys(canonicalHeadersMap).sort();
  const canonicalHeaders = sortedHeaderNames
    .map((h) => `${h}:${canonicalHeadersMap[h].trim()}\n`)
    .join('');
  const signedHeaders = sortedHeaderNames.join(';');

  const queryPairs = Array.from(params.url.searchParams.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalUri = encodeRfc3986Path(params.url.pathname || '/');
  const canonicalRequest = [
    params.method,
    canonicalUri,
    queryPairs,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${params.region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    ...canonicalHeadersMap,
    Authorization: authorization,
  };
}

export class S3CompatibleStorageAdapter implements BlobStorageAdapter {
  public readonly provider = 's3' as const;

  constructor(private readonly config: S3AdapterConfig) {}

  private buildObjectUrl(key: string): URL {
    const cleanKey = key.replace(/^\/+/, '');
    const base = new URL(this.config.endpoint);
    if (this.config.forcePathStyle !== false) {
      base.pathname = `${base.pathname.replace(/\/+$/, '')}/${this.config.bucket}/${cleanKey}`;
    } else {
      base.hostname = `${this.config.bucket}.${base.hostname}`;
      base.pathname = `${base.pathname.replace(/\/+$/, '')}/${cleanKey}`;
    }
    return base;
  }

  public async put(
    key: string,
    data: Buffer,
    contentType = 'application/octet-stream'
  ): Promise<void> {
    const url = this.buildObjectUrl(key);
    const headers = signAwsV4Request({
      method: 'PUT',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      body: data,
      contentType,
    });
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      throw new Error(`S3 PUT failed (${res.status}) for key '${key}'`);
    }
  }

  public async get(key: string): Promise<Buffer | null> {
    const url = this.buildObjectUrl(key);
    const headers = signAwsV4Request({
      method: 'GET',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
    });
    const res = await fetch(url, { method: 'GET', headers });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`S3 GET failed (${res.status}) for key '${key}'`);
    }
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  public async delete(key: string): Promise<void> {
    const url = this.buildObjectUrl(key);
    const headers = signAwsV4Request({
      method: 'DELETE',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
    });
    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok && res.status !== 404 && res.status !== 204) {
      throw new Error(`S3 DELETE failed (${res.status}) for key '${key}'`);
    }
  }

  public async deletePrefix(prefix: string): Promise<number> {
    const cleanPrefix = prefix.replace(/^\/+/, '');
    const listUrl = new URL(this.config.endpoint);
    if (this.config.forcePathStyle !== false) {
      listUrl.pathname = `${listUrl.pathname.replace(/\/+$/, '')}/${this.config.bucket}`;
    } else {
      listUrl.hostname = `${this.config.bucket}.${listUrl.hostname}`;
    }
    listUrl.searchParams.set('list-type', '2');
    listUrl.searchParams.set('prefix', cleanPrefix);

    const headers = signAwsV4Request({
      method: 'GET',
      url: listUrl,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
    });

    const res = await fetch(listUrl, { method: 'GET', headers });
    if (!res.ok) return 0;
    const xml = await res.text();
    const keys = Array.from(xml.matchAll(/<Key>([^<]+)<\/Key>/g)).map((m) => m[1]);
    await Promise.all(keys.map((k) => this.delete(k).catch(() => {})));
    return keys.length;
  }
}
