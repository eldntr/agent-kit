import crypto from 'node:crypto';
import path from 'node:path';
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
    const sizeBytes = Buffer.byteLength(params.content, encoding);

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
        content: params.content,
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
    return rest as unknown as SessionFileRecord;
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
    return rest as unknown as SessionFileRecord;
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
    const res = await db.collection('session_files').deleteMany(filter);
    return res.deletedCount;
  }
}
