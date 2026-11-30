import crypto from 'node:crypto';
import path from 'node:path';
import {
  buildSessionBlobKey,
  getBlobStorageAdapter,
  type StorageProviderName,
} from '../../storage';
import { getDb, utcNowIso } from '../connection';
import { buildSessionFileFilter, normalizeUserId } from './shared';

export interface SessionFileRecord {
  id: string;
  session_id: string;
  user_id: string;
  filename: string;
  file_type: 'csv' | 'json' | 'txt' | 'png' | 'other';
  encoding?: 'utf8' | 'base64';
  size_bytes: number;
  summary?: string;
  storage_provider?: StorageProviderName;
  storage_key?: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export class SessionFilesRepository {
  static async saveFile(params: {
    sessionId: string;
    userId?: string;
    filename: string;
    content: string;
    encoding?: 'utf8' | 'base64';
    fileType?: 'csv' | 'json' | 'txt' | 'png' | 'other';
    summary?: string;
  }): Promise<SessionFileRecord> {
    const db = await getDb();
    const now = utcNowIso();
    const effUser = normalizeUserId(params.userId);
    const cleanFilename = path.basename(params.filename).trim();
    const ext = cleanFilename.split('.').pop()?.toLowerCase() || '';
    const fileType = (params.fileType ||
      (ext === 'csv' || ext === 'json' || ext === 'txt' || ext === 'png'
        ? ext
        : 'other')) as SessionFileRecord['file_type'];
    const encoding: 'utf8' | 'base64' = params.encoding === 'base64' ? 'base64' : 'utf8';
    const rawBuf = Buffer.from(params.content, encoding);
    const sizeBytes = rawBuf.byteLength;

    const adapter = getBlobStorageAdapter();
    let storageProvider: StorageProviderName = 'mongo';
    let storageKey: string | undefined;
    let storedContent = params.content;

    if (adapter) {
      storageProvider = adapter.provider;
      storageKey = buildSessionBlobKey(effUser, params.sessionId, cleanFilename);
      const mimeType =
        fileType === 'png'
          ? 'image/png'
          : fileType === 'csv'
            ? 'text/csv; charset=utf-8'
            : fileType === 'json'
              ? 'application/json; charset=utf-8'
              : 'text/plain; charset=utf-8';
      await adapter.put(storageKey, rawBuf, mimeType);
      storedContent = '';
    }

    const filter = {
      session_id: params.sessionId,
      user_id: effUser,
      filename: cleanFilename,
    };

    const updateDoc = {
      $set: {
        session_id: params.sessionId,
        user_id: effUser,
        filename: cleanFilename,
        file_type: fileType,
        encoding,
        size_bytes: sizeBytes,
        summary: params.summary || '',
        storage_provider: storageProvider,
        ...(storageKey ? { storage_key: storageKey } : { storage_key: '' }),
        content: storedContent,
        updated_at: now,
      },
      $setOnInsert: {
        id: crypto.randomUUID(),
        created_at: now,
      },
    };

    const saved = await db
      .collection('session_files')
      .findOneAndUpdate(filter, updateDoc, { upsert: true, returnDocument: 'after' });
    const { _id, ...rest } = saved as Record<string, unknown>;
    return {
      ...(rest as unknown as SessionFileRecord),
      content: params.content,
    };
  }

  static async getFile(
    sessionId: string,
    filename: string,
    userId?: string
  ): Promise<SessionFileRecord | null> {
    const db = await getDb();
    const cleanFilename = path.basename(filename).trim();
    const doc = await db.collection('session_files').findOne({
      ...buildSessionFileFilter(sessionId, userId),
      filename: cleanFilename,
    });
    if (!doc) return null;
    const { _id, ...rest } = doc as Record<string, unknown>;
    const record = rest as unknown as SessionFileRecord;

    if (
      record.storage_key &&
      record.storage_provider &&
      record.storage_provider !== 'mongo' &&
      !record.content
    ) {
      const adapter = getBlobStorageAdapter(record.storage_provider);
      if (adapter) {
        const buf = await adapter.get(record.storage_key);
        if (buf) {
          record.content = buf.toString(record.encoding === 'base64' ? 'base64' : 'utf8');
        }
      }
    }

    return record;
  }

  static async listFiles(
    sessionId: string,
    userId?: string
  ): Promise<Omit<SessionFileRecord, 'content'>[]> {
    const db = await getDb();
    const docs = await db
      .collection('session_files')
      .find(buildSessionFileFilter(sessionId, userId))
      .project({ content: 0 })
      .sort({ updated_at: -1 })
      .limit(200)
      .toArray();

    return docs.map(({ _id, ...rest }: Record<string, unknown>) => ({
      ...(rest as Omit<SessionFileRecord, 'content'>),
      id: typeof rest.id === 'string' && rest.id ? rest.id : String(_id),
    }));
  }

  static async deleteFile(sessionId: string, filename: string, userId?: string): Promise<boolean> {
    const db = await getDb();
    const cleanFilename = path.basename(filename).trim();
    const existing = await db.collection('session_files').findOne(
      {
        ...buildSessionFileFilter(sessionId, userId),
        filename: cleanFilename,
      },
      { projection: { storage_provider: 1, storage_key: 1 } }
    );
    if (
      existing?.storage_key &&
      existing.storage_provider &&
      existing.storage_provider !== 'mongo'
    ) {
      const adapter = getBlobStorageAdapter(existing.storage_provider as StorageProviderName);
      await adapter?.delete(String(existing.storage_key)).catch(() => {});
    }
    const res = await db.collection('session_files').deleteOne({
      ...buildSessionFileFilter(sessionId, userId),
      filename: cleanFilename,
    });
    return res.deletedCount > 0;
  }

  static async deleteSessionFiles(sessionId: string, userId?: string): Promise<number> {
    const db = await getDb();
    const filter =
      userId !== undefined ? buildSessionFileFilter(sessionId, userId) : { session_id: sessionId };
    const docs = await db
      .collection('session_files')
      .find(filter, { projection: { storage_provider: 1, storage_key: 1 } })
      .toArray();
    for (const doc of docs) {
      if (doc.storage_key && doc.storage_provider && doc.storage_provider !== 'mongo') {
        const adapter = getBlobStorageAdapter(doc.storage_provider as StorageProviderName);
        await adapter?.delete(String(doc.storage_key)).catch(() => {});
      }
    }
    const res = await db.collection('session_files').deleteMany(filter);
    return res.deletedCount;
  }
}
