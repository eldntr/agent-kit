import crypto from 'crypto';
import { appConfig } from '../config/env';
import { getDb, utcNowIso } from './connection';
import { seedPrompts } from './seed';
import {
  loadServiceSeeds,
  type NormalizedServiceSeed,
  type SeedModelProvider,
} from './seed-loader';

export class MCPServerRepository {
  static async listServers(userId?: string): Promise<any[]> {
    const db = await getDb();
    const query = userId
      ? {
          $or: [
            { is_system: true },
            { is_public: true },
            { user_id: userId },
            { user_id: { $exists: false } },
          ],
        }
      : {};
    const docs = await db
      .collection('mcp_servers')
      .find(query)
      .sort({ created_at: -1 })
      .toArray();
    return docs.map(({ _id, ...rest }) => ({
      ...rest,
      id: rest.id || String(_id),
    }));
  }

  static async createServer(data: any, userId = 'default'): Promise<any> {
    const db = await getDb();
    const record = {
      id: crypto.randomUUID(),
      user_id: data.user_id || userId,
      name: data.name,
      url: data.url,
      transport: data.transport || 'sse',
      description: data.description || '',
      headers: data.headers || {},
      is_public: data.is_public ?? false,
      is_system: false,
      is_active: true,
      created_at: utcNowIso(),
    };
    await db.collection('mcp_servers').insertOne({ ...record });
    return record;
  }

  static async deleteServer(serverId: string, userId = 'default'): Promise<boolean> {
    const db = await getDb();
    const res = await db.collection('mcp_servers').deleteOne({
      $or: [{ id: serverId }, { name: serverId }],
      is_system: { $ne: true },
      user_id: userId,
    });
    return res.deletedCount > 0;
  }
}

export interface ModelRecord {
  id: string;
  user_id: string;
  model_id: string;
  label: string;
  provider: SeedModelProvider;
  description: string;
  is_default: boolean;
  is_system: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SaveModelInput {
  model_id?: string;
  label?: string;
  provider?: string;
  description?: string;
}

function normalizeModelRecord(doc: Record<string, unknown>): ModelRecord {
  const { _id, ...rest } = doc;
  const modelId = String(rest.model_id || '');

  return {
    id: String(rest.id || _id || ''),
    user_id: String(rest.user_id || 'system'),
    model_id: modelId,
    label: String(rest.label || modelId),
    provider: 'openrouter',
    description: typeof rest.description === 'string' ? rest.description : '',
    is_default: Boolean(rest.is_default),
    is_system: Boolean(rest.is_system),
    is_active: rest.is_active !== false,
    created_at: String(rest.created_at || ''),
    updated_at: String(rest.updated_at || ''),
  };
}

/**
 * Persists and queries system + user-saved LLM models in MongoDB collection `models`.
 */
export class ModelRepository {
  static async listModels(userId = 'default'): Promise<ModelRecord[]> {
    const db = await getDb();
    const docs = await db
      .collection('models')
      .find({
        is_active: { $ne: false },
        $or: [
          { is_system: true },
          { user_id: userId },
          { user_id: 'default' },
        ],
      })
      .sort({ is_default: -1, is_system: -1, created_at: 1 })
      .toArray();

    return docs.map((doc) => normalizeModelRecord(doc as Record<string, unknown>));
  }

  static async saveModel(
    data: SaveModelInput,
    userId = 'default'
  ): Promise<ModelRecord> {
    const modelId = typeof data.model_id === 'string' ? data.model_id.trim() : '';
    if (
      !modelId ||
      modelId.length > appConfig.llm.maxModelIdLength ||
      /\s/.test(modelId)
    ) {
      throw new Error(
        `Model ID must be a non-empty string up to ${appConfig.llm.maxModelIdLength} characters without whitespace.`
      );
    }

    const effUser = (userId || 'default').trim() || 'default';
    const provider: SeedModelProvider = 'openrouter';

    const label =
      typeof data.label === 'string' && data.label.trim()
        ? data.label.trim()
        : modelId;
    const description =
      typeof data.description === 'string' ? data.description.trim() : '';
    const now = utcNowIso();

    const db = await getDb();
    const col = db.collection('models');

    await col.updateOne(
      { model_id: modelId, user_id: effUser, is_system: false },
      {
        $set: {
          model_id: modelId,
          label,
          provider,
          description,
          is_active: true,
          updated_at: now,
        },
        $setOnInsert: {
          id: crypto.randomUUID(),
          user_id: effUser,
          is_default: false,
          is_system: false,
          created_at: now,
        },
      },
      { upsert: true }
    );

    const saved = await col.findOne({
      model_id: modelId,
      user_id: effUser,
      is_system: false,
    });
    if (!saved) {
      throw new Error(`Failed to persist model '${modelId}'.`);
    }
    return normalizeModelRecord(saved as Record<string, unknown>);
  }

  static async deleteModel(
    idOrModelId: string,
    userId = 'default'
  ): Promise<boolean> {
    const target = idOrModelId.trim();
    if (!target) return false;
    const effUser = (userId || 'default').trim() || 'default';
    const db = await getDb();
    const res = await db.collection('models').deleteOne({
      $or: [{ id: target }, { model_id: target }],
      is_system: { $ne: true },
      user_id: effUser,
    });
    return res.deletedCount > 0;
  }
}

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
    const db = await getDb();
    const filter = userId
      ? {
          $or: [
            { is_system: true },
            { is_public: true },
            { user_id: userId },
          ],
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
  }

  static async getSkill(
    nameOrId: string,
    userId?: string
  ): Promise<SkillRecord | null> {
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

  static async createSkill(
    data: Partial<SkillRecord>,
    userId = 'default'
  ): Promise<SkillRecord> {
    const db = await getDb();
    const now = utcNowIso();
    const effUser = (data.user_id || userId || 'default').trim() || 'default';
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

    await db.collection('skills').updateOne(
      { name: cleanName, user_id: effUser, is_system: false },
      { $set: record },
      { upsert: true }
    );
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
    if (data.description !== undefined)
      updates.description = String(data.description).trim();
    if (data.triggers !== undefined) {
      updates.triggers = Array.isArray(data.triggers)
        ? data.triggers.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
        : [];
    }
    if (data.content !== undefined) updates.content = String(data.content).trim();
    if (data.is_public !== undefined) updates.is_public = Boolean(data.is_public);

    await db.collection('skills').updateOne({ _id: doc._id }, { $set: updates });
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

export interface ServiceRecord {
  id: string;
  name: string;
  label: string;
  url: string;
  timeout_ms: number;
  default_limit?: number;
  description: string;
  is_system: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const SERVICE_CACHE_TTL_MS = 60_000;

let cachedServices: Map<string, ServiceRecord> | null = null;
let cacheTimestamp = 0;

function normalizeServiceRecord(doc: Record<string, unknown>): ServiceRecord {
  const { _id, ...rest } = doc;
  const name = String(rest.name || '').trim().toLowerCase();
  const url = String(rest.url || '').trim().replace(/\/+$/, '');
  const timeoutMs =
    typeof rest.timeout_ms === 'number' &&
    Number.isFinite(rest.timeout_ms) &&
    rest.timeout_ms >= 500
      ? Math.trunc(rest.timeout_ms)
      : 5000;
  const defaultLimit =
    typeof rest.default_limit === 'number' &&
    Number.isFinite(rest.default_limit) &&
    rest.default_limit >= 1
      ? Math.trunc(rest.default_limit)
      : undefined;

  return {
    id: String(rest.id || _id || ''),
    name,
    label: String(rest.label || name),
    url,
    timeout_ms: timeoutMs,
    ...(defaultLimit !== undefined ? { default_limit: defaultLimit } : {}),
    description: typeof rest.description === 'string' ? rest.description : '',
    is_system: rest.is_system !== false,
    is_active: rest.is_active !== false,
    created_at: String(rest.created_at || ''),
    updated_at: String(rest.updated_at || ''),
  };
}

function seedToRecord(seed: NormalizedServiceSeed): ServiceRecord {
  return {
    id: seed.id || crypto.randomUUID(),
    name: seed.name,
    label: seed.label,
    url: seed.url,
    timeout_ms: seed.timeout_ms,
    ...(seed.default_limit !== undefined
      ? { default_limit: seed.default_limit }
      : {}),
    description: seed.description,
    is_system: seed.is_system,
    is_active: seed.is_active,
    created_at: '',
    updated_at: '',
  };
}

function loadFallbackServicesMap(): Map<string, ServiceRecord> {
  const map = new Map<string, ServiceRecord>();
  for (const seed of loadServiceSeeds()) {
    if (!seed.is_active) continue;
    map.set(seed.name, seedToRecord(seed));
  }
  return map;
}

/**
 * Reads external REST service endpoints from MongoDB (`services` collection)
 * with a 60-second in-memory TTL cache and seed-manifest fallback.
 */
export class ServicesRepository {
  static clearCache(): void {
    cachedServices = null;
    cacheTimestamp = 0;
  }

  static async listServices(): Promise<ServiceRecord[]> {
    const now = Date.now();
    if (cachedServices && now - cacheTimestamp < SERVICE_CACHE_TTL_MS) {
      return [...cachedServices.values()];
    }

    try {
      const db = await getDb();
      const col = db.collection('services');
      const docs = await col
        .find({ is_active: { $ne: false } })
        .sort({ name: 1 })
        .toArray();

      if (docs.length === 0) {
        const totalDocs = await col.countDocuments({}, { limit: 1 });
        if (totalDocs === 0) {
          return [...loadFallbackServicesMap().values()];
        }
      }

      const nextMap = new Map<string, ServiceRecord>();
      for (const doc of docs) {
        const record = normalizeServiceRecord(doc as Record<string, unknown>);
        if (record.name && record.url) {
          nextMap.set(record.name, record);
        }
      }

      cachedServices = nextMap;
      cacheTimestamp = now;
      return [...nextMap.values()];
    } catch {
      return [...loadFallbackServicesMap().values()];
    }
  }

  static async getService(name: string): Promise<ServiceRecord | null> {
    const key = name.trim().toLowerCase();
    if (!key) return null;

    const now = Date.now();
    if (cachedServices && now - cacheTimestamp < SERVICE_CACHE_TTL_MS) {
      return cachedServices.get(key) ?? null;
    }

    const services = await ServicesRepository.listServices();
    return services.find((svc) => svc.name === key) ?? null;
  }
}

export class PromptsRepository {
  static async getPrompt(name: string): Promise<string> {
    const db = await getDb();
    let doc = await db.collection('prompts').findOne({ name });
    if (!doc) {
      await seedPrompts(db);
      doc = await db.collection('prompts').findOne({ name });
    }
    if (doc && typeof doc.content === 'string') {
      return doc.content;
    }
    throw new Error(`Prompt '${name}' not found in MongoDB.`);
  }

  static async savePrompt(name: string, content: string): Promise<boolean> {
    const db = await getDb();
    const now = utcNowIso();
    await db.collection('prompts').updateOne(
      { name },
      {
        $set: {
          content,
          updated_at: now,
        },
      },
      { upsert: true }
    );
    return true;
  }
}
