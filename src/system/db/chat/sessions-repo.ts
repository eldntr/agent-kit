import crypto from 'node:crypto';
import { cleanupSessionSandbox } from '../../sandbox/runner';
import { getDb, utcNowIso } from '../connection';
import { SessionFilesRepository } from './files-repo';
import { normalizeUserId } from './shared';

export class ChatSessionRepository {
  static async listSessions(userId = 'default', limit = 50): Promise<any[]> {
    const db = await getDb();
    const clampedLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)));
    const query =
      userId !== 'default'
        ? { user_id: userId }
        : { $or: [{ user_id: 'default' }, { user_id: { $exists: false } }] };

    const docs = await db
      .collection('sessions')
      .find(query, {
        projection: {
          _id: 0,
          id: 1,
          user_id: 1,
          title: 1,
          created_at: 1,
          updated_at: 1,
          automation_slug: 1,
          automation_id: 1,
          automation_name: 1,
          decision: 1,
          model: 1,
          message_count: 1,
        },
      })
      .sort({ updated_at: -1 })
      .limit(clampedLimit)
      .toArray();

    return docs.map((rest) => ({
      ...rest,
      id: rest.id,
      memory: [],
      todos: [],
      active_skills: [],
    }));
  }

  static async getSession(sessionId: string): Promise<any | null> {
    const db = await getDb();
    const doc = await db.collection('sessions').findOne({ id: sessionId });
    if (!doc) return null;
    const { _id, ...rest } = doc;
    return {
      ...rest,
      id: rest.id || String(_id),
      memory: rest.memory || [],
      todos: rest.todos || [],
    };
  }

  static async createSession(
    title = 'New chat',
    sessionId?: string,
    userId = 'default',
    metadata?: Record<string, any>
  ): Promise<any> {
    const db = await getDb();
    const effUser = normalizeUserId(userId);
    const now = utcNowIso();
    const sid = sessionId || crypto.randomUUID();

    if (sessionId) {
      const existing = await ChatSessionRepository.getSession(sid);
      if (existing) {
        if (normalizeUserId(existing.user_id) !== effUser) {
          throw new Error('Session ID already exists');
        }
        return existing;
      }
    }

    const record = {
      id: sid,
      user_id: effUser,
      title,
      memory: [],
      todos: [],
      active_skills: [],
      created_at: now,
      updated_at: now,
      message_count: 0,
      ...(metadata || {}),
    };
    await db
      .collection('sessions')
      .updateOne({ id: sid }, { $setOnInsert: record }, { upsert: true });
    const created = await ChatSessionRepository.getSession(sid);
    if (created && normalizeUserId(created.user_id) !== effUser) {
      throw new Error('Session ID already exists');
    }
    return created || record;
  }

  static async ensureSession(
    sessionId: string,
    title = 'New chat',
    userId = 'default',
    metadata?: Record<string, any>
  ): Promise<any> {
    const effUser = normalizeUserId(userId);
    const existing = await ChatSessionRepository.getSession(sessionId);
    if (existing) {
      if (normalizeUserId(existing.user_id) !== effUser) {
        throw new Error('Forbidden: session belongs to another account');
      }
      if (metadata && Object.keys(metadata).length > 0) {
        await ChatSessionRepository.updateSession(sessionId, metadata);
      }
      return existing;
    }
    return ChatSessionRepository.createSession(title, sessionId, effUser, metadata);
  }

  static async updateSession(sessionId: string, patch: Record<string, any>): Promise<void> {
    const db = await getDb();
    await db
      .collection('sessions')
      .updateOne({ id: sessionId }, { $set: { ...patch, updated_at: utcNowIso() } });
  }

  static async updateSessionTitle(sessionId: string, title: string): Promise<void> {
    const db = await getDb();
    await db
      .collection('sessions')
      .updateOne({ id: sessionId }, { $set: { title, updated_at: utcNowIso() } });
  }

  static async addMemoryItem(sessionId: string, fact: string): Promise<string[]> {
    const clean = fact.trim();
    if (!clean) return [];
    const db = await getDb();
    await ChatSessionRepository.ensureSession(sessionId);
    const updated = await db.collection('sessions').findOneAndUpdate(
      { id: sessionId },
      {
        $addToSet: { memory: clean } as any,
        $set: { updated_at: utcNowIso() },
      },
      { returnDocument: 'after', projection: { memory: 1 } }
    );
    return (updated?.memory as string[]) || [];
  }

  static async removeMemoryItem(sessionId: string, keyword: string): Promise<string[]> {
    const session = await ChatSessionRepository.getSession(sessionId);
    if (!session) return [];
    const kw = keyword.trim().toLowerCase();
    const newMem = (session.memory || []).filter((m: string) => !m.toLowerCase().includes(kw));
    const db = await getDb();
    await db
      .collection('sessions')
      .updateOne({ id: sessionId }, { $set: { memory: newMem, updated_at: utcNowIso() } });
    return newMem;
  }

  static async updateTodos(sessionId: string, todos: any[]): Promise<any[]> {
    const db = await getDb();
    await ChatSessionRepository.ensureSession(sessionId);
    await db
      .collection('sessions')
      .updateOne({ id: sessionId }, { $set: { todos, updated_at: utcNowIso() } });
    return todos;
  }

  static async deleteSession(sessionId: string, userId?: string): Promise<boolean> {
    const existing = await ChatSessionRepository.getSession(sessionId);
    if (!existing) return false;
    const existingOwner = normalizeUserId(existing.user_id);
    if (userId !== undefined && existingOwner !== normalizeUserId(userId)) {
      return false;
    }
    await cleanupSessionSandbox(sessionId, existingOwner).catch(() => {});
    await SessionFilesRepository.deleteSessionFiles(sessionId, existingOwner).catch(() => {});
    const db = await getDb();
    const res = await db.collection('sessions').deleteOne({ id: sessionId });
    await db.collection('messages').deleteMany({ session_id: sessionId });
    return res.deletedCount > 0;
  }

  static async addMessage(params: {
    session_id: string;
    user_id?: string;
    role: string;
    content: string;
    thoughts?: string[];
    tool_traces?: any[];
    todos?: any[];
    blocks?: any[];
    usage?: Record<string, any>;
  }): Promise<any> {
    const db = await getDb();
    const now = utcNowIso();
    await ChatSessionRepository.ensureSession(
      params.session_id,
      'New chat',
      params.user_id || 'default'
    );
    const msg = {
      id: crypto.randomUUID(),
      session_id: params.session_id,
      user_id: params.user_id || 'default',
      role: params.role,
      content: params.content,
      thoughts: params.thoughts || [],
      tool_traces: params.tool_traces || [],
      todos: params.todos || [],
      blocks: params.blocks || [],
      ...(params.usage ? { usage: params.usage } : {}),
      created_at: now,
    };
    await db.collection('messages').insertOne({ ...msg });
    await db.collection('sessions').updateOne(
      { id: params.session_id },
      {
        $set: { updated_at: now },
        $inc: { message_count: 1 },
      }
    );
    return msg;
  }

  static async getMessages(sessionId: string, limit = 200): Promise<any[]> {
    const db = await getDb();
    const clampedLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 200)));
    const docs = await db
      .collection('messages')
      .find({ session_id: sessionId })
      .sort({ created_at: -1 })
      .limit(clampedLimit)
      .toArray();
    docs.reverse();
    return docs.map(({ _id, ...rest }) => ({
      ...rest,
      id: rest.id || String(_id),
    }));
  }

  static async compactMessages(
    sessionId: string,
    summaryText: string,
    keepRecentCount: number
  ): Promise<{ removed: number; remaining: number }> {
    const db = await getDb();
    const col = db.collection('messages');
    const docs = await col
      .find({ session_id: sessionId }, { projection: { _id: 1, created_at: 1 } })
      .sort({ created_at: 1 })
      .toArray();

    if (docs.length <= keepRecentCount) {
      return { removed: 0, remaining: docs.length };
    }

    const toRemove = docs.slice(0, docs.length - keepRecentCount);
    const removeIds = toRemove.map((d) => d._id);

    const firstKept = docs[docs.length - keepRecentCount];
    const summaryTs = firstKept?.created_at
      ? new Date(new Date(String(firstKept.created_at)).getTime() - 1).toISOString()
      : utcNowIso();

    const session = await this.getSession(sessionId);
    // Insert summary before deleting older messages so failures cannot cause silent history loss
    await col.insertOne({
      id: crypto.randomUUID(),
      session_id: sessionId,
      user_id: String(session?.user_id || 'default'),
      role: 'system',
      content: `[COMPACTED CONTEXT SUMMARY]\n${summaryText}`,
      thoughts: [],
      tool_traces: [],
      todos: [],
      blocks: [],
      created_at: summaryTs,
    });

    await col.deleteMany({ _id: { $in: removeIds } });

    const remaining = keepRecentCount + 1;
    await db
      .collection('sessions')
      .updateOne(
        { id: sessionId },
        { $set: { message_count: remaining, updated_at: utcNowIso() } }
      );

    return {
      removed: toRemove.length,
      remaining,
    };
  }
}
