import crypto from 'node:crypto';
import { appConfig } from '../../config/env';
import { getDb, utcNowIso } from '../connection';
import type { SeedModelProvider } from '../seed-loader';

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
        $or: [{ is_system: true }, { user_id: userId }, { user_id: 'default' }],
      })
      .sort({ is_default: -1, is_system: -1, created_at: 1 })
      .toArray();

    return docs.map((doc) => normalizeModelRecord(doc as Record<string, unknown>));
  }

  static async saveModel(data: SaveModelInput, userId = 'default'): Promise<ModelRecord> {
    const modelId = typeof data.model_id === 'string' ? data.model_id.trim() : '';
    if (!modelId || modelId.length > appConfig.llm.maxModelIdLength || /\s/.test(modelId)) {
      throw new Error(
        `Model ID must be a non-empty string up to ${appConfig.llm.maxModelIdLength} characters without whitespace.`
      );
    }

    const effUser = (userId || 'default').trim() || 'default';
    const provider: SeedModelProvider = 'openrouter';

    const label = typeof data.label === 'string' && data.label.trim() ? data.label.trim() : modelId;
    const description = typeof data.description === 'string' ? data.description.trim() : '';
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

  static async deleteModel(idOrModelId: string, userId = 'default'): Promise<boolean> {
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
