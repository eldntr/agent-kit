import crypto from 'node:crypto';
import { getDb, utcNowIso } from '../connection';
import { buildTenantOwnershipFilter, normalizeUserId } from './shared';

export interface UserMemoryRecord {
  id: string;
  user_id: string;
  content: string;
  category: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

/**
 * Persists cross-session long-term memories strictly isolated per `user_id`.
 */
export class UserMemoryRepository {
  static async saveMemory(params: {
    userId: string;
    content: string;
    category?: string;
    tags?: string[];
  }): Promise<UserMemoryRecord> {
    const db = await getDb();
    const userId = normalizeUserId(params.userId);
    const cleanContent = params.content.trim();
    if (!cleanContent) {
      throw new Error('Memory content cannot be empty.');
    }

    const category = (params.category || 'general').trim() || 'general';
    const tags = Array.isArray(params.tags)
      ? params.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
      : [];
    const now = utcNowIso();

    const col = db.collection('user_memories');
    const existing = await col.findOne({ user_id: userId, content: cleanContent });
    if (existing) {
      await col.updateOne(
        { id: existing.id, user_id: userId },
        { $set: { category, tags, updated_at: now } }
      );
      const { _id, ...rest } = existing as Record<string, unknown>;
      return {
        ...(rest as unknown as UserMemoryRecord),
        category,
        tags,
        updated_at: now,
      };
    }

    const record: UserMemoryRecord = {
      id: `mem_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      user_id: userId,
      content: cleanContent,
      category,
      tags,
      created_at: now,
      updated_at: now,
    };

    await col.insertOne({ ...record });
    return record;
  }

  static async listMemories(userId: string, limit = 25): Promise<UserMemoryRecord[]> {
    const db = await getDb();
    const cleanUser = normalizeUserId(userId);
    const clampedLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 25)));
    const docs = await db
      .collection('user_memories')
      .find(buildTenantOwnershipFilter(cleanUser))
      .sort({ updated_at: -1 })
      .limit(clampedLimit)
      .toArray();

    return docs.map(({ _id, ...rest }: Record<string, unknown>) => ({
      ...(rest as unknown as UserMemoryRecord),
      id: typeof rest.id === 'string' ? rest.id : String(_id),
    }));
  }

  static async searchMemories(
    userId: string,
    query: string,
    limit = 10
  ): Promise<UserMemoryRecord[]> {
    const cleanUser = normalizeUserId(userId);
    const clampedLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)));
    const q = (query || '').trim();
    if (!q) return this.listMemories(cleanUser, clampedLimit);

    try {
      const db = await getDb();
      const textDocs = await db
        .collection('user_memories')
        .find(
          { ...buildTenantOwnershipFilter(cleanUser), $text: { $search: q } },
          { projection: { score: { $meta: 'textScore' } } }
        )
        .sort({ score: { $meta: 'textScore' }, updated_at: -1 })
        .limit(clampedLimit)
        .toArray();

      if (textDocs.length > 0) {
        return textDocs.map(({ _id, score: _score, ...rest }: Record<string, unknown>) => ({
          ...(rest as unknown as UserMemoryRecord),
          id: typeof rest.id === 'string' ? rest.id : String(_id),
        }));
      }
    } catch {
      // Fall back to bounded in-memory substring scan when $text index is not yet created
    }

    const all = await this.listMemories(cleanUser, 200);
    const qLower = q.toLowerCase();
    const terms = qLower.split(/\s+/).filter(Boolean);
    const scored = all
      .map((item) => {
        const hay = `${item.content} ${item.category} ${(item.tags || []).join(' ')}`.toLowerCase();
        let score = hay.includes(qLower) ? 5 : 0;
        for (const t of terms) {
          if (hay.includes(t)) score += 1;
        }
        return { item, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored.slice(0, clampedLimit).map((s) => s.item);
  }

  static async deleteMemory(idOrKeyword: string, userId: string): Promise<number> {
    const db = await getDb();
    const cleanUser = normalizeUserId(userId);
    const target = idOrKeyword.trim();
    if (!target) return 0;

    const byId = await db.collection('user_memories').deleteOne({
      id: target,
      ...buildTenantOwnershipFilter(cleanUser),
    });
    if (byId.deletedCount > 0) return byId.deletedCount;

    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const byKeyword = await db.collection('user_memories').deleteMany({
      user_id: cleanUser,
      content: { $regex: escaped, $options: 'i' },
    });
    return byKeyword.deletedCount;
  }
}
