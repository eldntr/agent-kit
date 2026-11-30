import crypto from 'node:crypto';
import { TtlCache } from '../../cache/ttl-cache';
import { getDb, utcNowIso } from '../connection';

const skillsListCache = new TtlCache<SkillRecord[]>({ ttlMs: 45_000, maxEntries: 128 });

export interface SkillRecord {
  id: string;
  user_id: string;
  name: string;
  title: string;
  category: string;
  description: string;
  triggers: string[];
  content: string;
  is_public: boolean;
  is_system: boolean;
  created_at: string;
  updated_at: string;
}

export class SkillsRepository {
  static async listSkills(userId?: string): Promise<SkillRecord[]> {
    const cacheKey = userId ? `u:${userId}` : 'public';
    const items = await skillsListCache.getOrSet(cacheKey, async () => {
      const db = await getDb();
      const filter = userId
        ? {
            $or: [{ is_system: true }, { is_public: true }, { user_id: userId }],
          }
        : { $or: [{ is_system: true }, { is_public: true }] };

      const docs = await db
        .collection('skills')
        .find(filter)
        .sort({ is_system: -1, name: 1 })
        .toArray();

      return docs.map((d) => {
        const { _id, ...rest } = d;
        return {
          id: rest.id || String(_id),
          user_id: rest.user_id || 'system',
          name: rest.name,
          title: rest.title || rest.name,
          category: rest.category || 'general',
          description: rest.description || '',
          triggers: Array.isArray(rest.triggers) ? rest.triggers : [],
          content: rest.content || '',
          is_public: rest.is_public ?? true,
          is_system: rest.is_system ?? false,
          created_at: rest.created_at || utcNowIso(),
          updated_at: rest.updated_at || utcNowIso(),
        };
      });
    });
    return items.map((s) => ({ ...s, triggers: [...s.triggers] }));
  }

  static async getSkill(nameOrId: string, userId?: string): Promise<SkillRecord | null> {
    const db = await getDb();
    if (userId) {
      const own = await db.collection('skills').findOne({
        $or: [{ name: nameOrId }, { id: nameOrId }],
        user_id: userId,
      });
      if (own) {
        const { _id, ...rest } = own;
        return { ...rest, id: rest.id || String(_id) } as SkillRecord;
      }
    }
    const pub = await db.collection('skills').findOne({
      $or: [{ name: nameOrId }, { id: nameOrId }],
      $and: [{ $or: [{ is_system: true }, { is_public: true }] }],
    });
    if (!pub) return null;
    const { _id, ...rest } = pub;
    return { ...rest, id: rest.id || String(_id) } as SkillRecord;
  }

  static async createSkill(data: Partial<SkillRecord>, userId = 'default'): Promise<SkillRecord> {
    const db = await getDb();
    const now = utcNowIso();
    const effUser = (userId || 'default').trim() || 'default';
    const cleanName = String(data.name || 'custom_skill')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/-/g, '_');

    const record: SkillRecord = {
      id: crypto.randomUUID(),
      user_id: effUser,
      name: cleanName,
      title: String(data.title || cleanName).trim(),
      category: data.category || 'general',
      description: String(data.description || '').trim(),
      triggers: Array.isArray(data.triggers)
        ? data.triggers.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
        : [],
      content: String(data.content || '').trim(),
      is_public: Boolean(data.is_public),
      is_system: false,
      created_at: now,
      updated_at: now,
    };

    await db
      .collection('skills')
      .updateOne(
        { name: cleanName, user_id: effUser, is_system: false },
        { $set: record },
        { upsert: true }
      );
    skillsListCache.clear();
    return record;
  }

  static async updateSkill(
    skillId: string,
    data: Partial<SkillRecord>,
    userId = 'default'
  ): Promise<SkillRecord | null> {
    const db = await getDb();
    const doc = await db.collection('skills').findOne({
      $or: [{ id: skillId }, { name: skillId }],
      user_id: userId,
      is_system: false,
    });
    if (!doc) return null;

    const updates: Record<string, any> = { updated_at: utcNowIso() };
    if (data.title !== undefined) updates.title = String(data.title).trim();
    if (data.category !== undefined) updates.category = data.category;
    if (data.description !== undefined) updates.description = String(data.description).trim();
    if (data.triggers !== undefined) {
      updates.triggers = Array.isArray(data.triggers)
        ? data.triggers.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
        : [];
    }
    if (data.content !== undefined) updates.content = String(data.content).trim();
    if (data.is_public !== undefined) updates.is_public = Boolean(data.is_public);

    await db.collection('skills').updateOne({ _id: doc._id }, { $set: updates });
    skillsListCache.clear();
    const updated = await db.collection('skills').findOne({ _id: doc._id });
    if (!updated) return null;
    const { _id, ...rest } = updated;
    return { ...rest, id: rest.id || String(_id) } as SkillRecord;
  }

  static async deleteSkill(skillId: string, userId = 'default'): Promise<boolean> {
    const db = await getDb();
    const res = await db.collection('skills').deleteOne({
      $or: [{ id: skillId }, { name: skillId }],
      user_id: userId,
      is_system: { $ne: true },
    });
    if (res.deletedCount > 0) {
      skillsListCache.clear();
    }
    return res.deletedCount > 0;
  }

  static async matchSkillsForQuery(
    userText: string,
    userId?: string,
    activeSkills?: string[]
  ): Promise<SkillRecord[]> {
    if (!userText || !userText.trim()) return [];
    const lowerText = userText.toLowerCase();
    const allVisible = await SkillsRepository.listSkills(userId);

    const mentionedNames = new Set(
      [...lowerText.matchAll(/@([a-z0-9_-]+)/g)].map((m) => m[1].toLowerCase())
    );
    const activeSet = activeSkills
      ? new Set(activeSkills.map((s) => s.trim().toLowerCase()))
      : null;

    const matched: SkillRecord[] = [];
    const seenNames = new Set<string>();

    for (const skill of allVisible) {
      const sName = skill.name.toLowerCase();
      if (seenNames.has(sName)) continue;
      if (mentionedNames.has(sName)) {
        matched.push(skill);
        seenNames.add(sName);
      }
    }

    for (const skill of allVisible) {
      const sName = skill.name.toLowerCase();
      if (seenNames.has(sName)) continue;
      if (activeSet && !activeSet.has(sName) && !activeSet.has(skill.id)) {
        continue;
      }
      if (skill.triggers.some((trig) => lowerText.includes(trig))) {
        matched.push(skill);
        seenNames.add(sName);
      }
    }

    return matched;
  }
}
