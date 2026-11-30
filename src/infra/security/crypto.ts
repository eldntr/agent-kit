import crypto from 'node:crypto';

const CIPHER_PREFIX = 'enc:v1:';

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypts a string-to-string record using AES-256-GCM (`enc:v1:<iv>:<tag>:<ciphertext>`).
 */
export function encryptRecord(plain: Record<string, string>, secret: string): string {
  const clean: Record<string, string> = {};
  for (const [key, val] of Object.entries(plain || {})) {
    const k = String(key || '').trim();
    if (k && typeof val === 'string') {
      clean[k] = val;
    }
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(secret), iv);
  const encoded = Buffer.from(JSON.stringify(clean), 'utf8');
  const encrypted = Buffer.concat([cipher.update(encoded), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${CIPHER_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts a record created by `encryptRecord`, or passes through legacy plaintext objects.
 */
export function decryptRecord(cipherOrPlain: unknown, secret: string): Record<string, string> {
  if (!cipherOrPlain) return {};

  if (typeof cipherOrPlain === 'object' && !Array.isArray(cipherOrPlain)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(cipherOrPlain as Record<string, unknown>)) {
      if (typeof v === 'string') {
        out[k] = v;
      }
    }
    return out;
  }

  if (typeof cipherOrPlain !== 'string') return {};
  if (!cipherOrPlain.startsWith(CIPHER_PREFIX)) return {};

  const parts = cipherOrPlain.slice(CIPHER_PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted record payload');
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');

  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveAesKey(secret), iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  const parsed = JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>;

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed || {})) {
    if (typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Replaces sensitive header values with a fixed mask for safe API responses.
 */
export function maskHeaders(
  headers: Record<string, string> | string | undefined
): Record<string, string> {
  if (!headers) return {};
  if (typeof headers === 'string') {
    return headers.startsWith(CIPHER_PREFIX) ? { _encrypted: '••••••••' } : {};
  }
  const masked: Record<string, string> = {};
  for (const key of Object.keys(headers)) {
    masked[key] = '••••••••';
  }
  return masked;
}
