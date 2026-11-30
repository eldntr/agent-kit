import crypto from 'crypto';
import { promisify } from 'util';
import { appConfig } from '../config/env';
import { getDb, utcNowIso } from './connection';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: crypto.ScryptOptions
) => Promise<Buffer>;

export interface UserRecord {
  id: string;
  username: string;
  name: string;
  email?: string;
  created_at: string;
  updated_at: string;
  last_login_at?: string;
}

export interface ApiKeyRecord {
  id: string;
  user_id: string;
  owner_id?: string;
  name: string;
  prefix: string;
  scopes: string[];
  created_at: string;
  expires_at?: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
}

export class UserRepository {
  private static async hashPassword(password: string, salt: string): Promise<string> {
    const derived = await scryptAsync(password, salt, 32, { N: 16384, r: 8, p: 1 });
    return derived.toString('hex');
  }

  private static verifyHash(computedHex: string, storedHex: string): boolean {
    if (typeof computedHex !== 'string' || typeof storedHex !== 'string') {
      return false;
    }
    const a = Buffer.from(computedHex, 'hex');
    const b = Buffer.from(storedHex, 'hex');
    if (a.length === 0 || a.length !== b.length) {
      return false;
    }
    return crypto.timingSafeEqual(a, b);
  }

  private static isDefaultLoginDisabled(): boolean {
    return process.env.NODE_ENV === 'production' || appConfig.auth.requireLogin;
  }

  static async ensureDefaultUser(): Promise<void> {
    if (this.isDefaultLoginDisabled()) {
      return;
    }
    const db = await getDb();
    const existing = await db.collection('users').findOne({ username: 'default' });
    if (!existing) {
      const salt = crypto.randomBytes(16).toString('hex');
      const randomPassword = crypto.randomBytes(24).toString('hex');
      const hash = await this.hashPassword(
        process.env.NODE_ENV === 'test' ? 'default' : randomPassword,
        salt
      );
      const now = utcNowIso();
      await db.collection('users').insertOne({
        id: 'user_default',
        username: 'default',
        name: 'Default Workspace',
        email: 'default@grader.local',
        salt,
        password_hash: hash,
        created_at: now,
        updated_at: now,
      });
    }
  }

  static async register(params: {
    username: string;
    password: string;
    name?: string;
    email?: string;
  }): Promise<UserRecord> {
    const db = await getDb();
    const cleanUsername = String(params.username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');

    if (!cleanUsername || cleanUsername.length < 3) {
      throw new Error('Username must be at least 3 characters (letters, numbers, underscores)');
    }
    if (cleanUsername === 'default') {
      throw new Error("Username 'default' is reserved");
    }
    if (!params.password || params.password.length < 8) {
      throw new Error('Password must be at least 8 characters');
    }

    const existing = await db.collection('users').findOne({ username: cleanUsername });
    if (existing) {
      throw new Error(`Username '@${cleanUsername}' is already registered`);
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await this.hashPassword(params.password, salt);
    const now = utcNowIso();
    const userId = `user_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const userDoc = {
      id: userId,
      username: cleanUsername,
      name: (params.name || cleanUsername).trim(),
      email: (params.email || '').trim(),
      salt,
      password_hash: hash,
      created_at: now,
      updated_at: now,
      last_login_at: now,
    };

    await db.collection('users').insertOne(userDoc);

    const { salt: _s, password_hash: _p, _id, ...safeUser } = userDoc as any;
    return safeUser as UserRecord;
  }

  static async login(params: { username: string; password: string }): Promise<UserRecord> {
    const db = await getDb();
    const cleanUsername = String(params.username || '')
      .trim()
      .toLowerCase();

    if (cleanUsername === 'default' && this.isDefaultLoginDisabled()) {
      throw new Error('Invalid username or password');
    }

    const user = await db.collection('users').findOne({ username: cleanUsername });
    if (!user) {
      throw new Error('Invalid username or password');
    }

    const computedHash = await this.hashPassword(params.password, user.salt);
    if (!this.verifyHash(computedHash, user.password_hash)) {
      throw new Error('Invalid username or password');
    }

    const now = utcNowIso();
    await db
      .collection('users')
      .updateOne({ username: cleanUsername }, { $set: { last_login_at: now } });

    const { salt: _s, password_hash: _p, _id, ...safeUser } = user as any;
    return { ...safeUser, last_login_at: now } as UserRecord;
  }

  static async getUser(usernameOrId: string): Promise<UserRecord | null> {
    const db = await getDb();
    const clean = String(usernameOrId || '')
      .trim()
      .toLowerCase();
    if (!clean) return null;

    const user = await db.collection('users').findOne({
      $or: [{ username: clean }, { id: clean }],
    });

    if (!user) {
      if (clean === 'default' && !this.isDefaultLoginDisabled()) {
        return {
          id: 'user_default',
          username: 'default',
          name: 'Default Workspace',
          created_at: '',
          updated_at: '',
        };
      }
      return null;
    }

    const { salt: _s, password_hash: _p, _id, ...safeUser } = user as any;
    return safeUser as UserRecord;
  }
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function generateRawApiKey(): {
  rawKey: string;
  prefix: string;
  keyHash: string;
} {
  const secretPart = crypto.randomBytes(24).toString('hex');
  const rawKey = `ak_${secretPart}`;
  return {
    rawKey,
    prefix: rawKey.slice(0, 10),
    keyHash: hashApiKey(rawKey),
  };
}

/**
 * Manages hashed user API keys (`ak_...`) for headless automation and CLI authentication.
 */
export class ApiKeysRepository {
  static async createKey(params: {
    userId: string;
    ownerId?: string;
    name: string;
    scopes?: string[];
    expiresInDays?: number;
  }): Promise<{ record: ApiKeyRecord; rawKey: string }> {
    const cleanName = params.name.trim();
    if (!cleanName) {
      throw new Error('API key name is required.');
    }

    const db = await getDb();
    const now = utcNowIso();
    const { rawKey, prefix, keyHash } = generateRawApiKey();
    const userId = (params.userId || 'default').trim() || 'default';
    const ownerId = params.ownerId?.trim();
    const expiresAt =
      typeof params.expiresInDays === 'number' && params.expiresInDays > 0
        ? new Date(Date.now() + Math.trunc(params.expiresInDays) * 86_400_000).toISOString()
        : null;

    const doc = {
      id: `key_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      user_id: userId,
      ...(ownerId ? { owner_id: ownerId } : {}),
      name: cleanName,
      prefix,
      key_hash: keyHash,
      scopes: Array.isArray(params.scopes) && params.scopes.length > 0 ? params.scopes : ['*'],
      created_at: now,
      expires_at: expiresAt,
      last_used_at: null,
      revoked_at: null,
    };

    await db.collection('api_keys').insertOne({ ...doc });
    const { key_hash: _ignored, ...record } = doc;
    return { record, rawKey };
  }

  static async verifyKey(rawKey: string): Promise<ApiKeyRecord | null> {
    const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!trimmed.startsWith('ak_') || trimmed.length < 16) {
      return null;
    }

    const db = await getDb();
    const keyHash = hashApiKey(trimmed);
    const doc = await db.collection('api_keys').findOne({
      key_hash: keyHash,
      revoked_at: null,
    });
    if (!doc) return null;

    if (typeof doc.expires_at === 'string' && doc.expires_at) {
      const expMs = Date.parse(doc.expires_at);
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        return null;
      }
    }

    const now = utcNowIso();
    await db
      .collection('api_keys')
      .updateOne({ id: doc.id }, { $set: { last_used_at: now } })
      .catch(() => {});

    const { _id, key_hash: _kh, ...rest } = doc as Record<string, unknown>;
    return {
      ...(rest as unknown as ApiKeyRecord),
      id: typeof rest.id === 'string' ? rest.id : String(_id),
      last_used_at: now,
    };
  }

  static async listKeys(userId: string): Promise<ApiKeyRecord[]> {
    const db = await getDb();
    const cleanUser = (userId || 'default').trim() || 'default';
    const docs = await db
      .collection('api_keys')
      .find({ user_id: cleanUser, revoked_at: null })
      .project({ key_hash: 0 })
      .sort({ created_at: -1 })
      .toArray();

    return docs.map(({ _id, ...rest }: Record<string, unknown>) => ({
      ...(rest as unknown as ApiKeyRecord),
      id: typeof rest.id === 'string' ? rest.id : String(_id),
    }));
  }

  static async revokeKey(keyId: string, userId: string): Promise<boolean> {
    const db = await getDb();
    const cleanUser = (userId || 'default').trim() || 'default';
    const res = await db
      .collection('api_keys')
      .updateOne(
        { id: keyId.trim(), user_id: cleanUser, revoked_at: null },
        { $set: { revoked_at: utcNowIso() } }
      );
    return res.modifiedCount > 0;
  }
}
