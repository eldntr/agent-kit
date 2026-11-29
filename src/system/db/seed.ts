import type { Db } from 'mongodb';
import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import crypto from 'crypto';
import { getDefaultModelId } from '../../llm/client';
import {
  getSeedsDir,
  loadAutomationSeeds,
  loadMcpServerSeeds,
  loadModelSeeds,
  loadServiceSeeds,
} from './seed-loader';

export function parseMarkdownFrontmatter(filePath: string): {
  meta: Record<string, unknown>;
  body: string;
} {
  const raw = fs.readFileSync(filePath, 'utf-8').trim();
  if (!raw.startsWith('---')) {
    return { meta: {}, body: raw };
  }
  const parts = raw.split('---');
  if (parts.length < 3) {
    return { meta: {}, body: raw };
  }
  const yamlPart = parts[1];
  const bodyPart = parts.slice(2).join('---').trim();
  let meta: Record<string, unknown> = {};
  try {
    meta = (yaml.load(yamlPart) as Record<string, unknown>) || {};
  } catch (err) {
    console.warn(`Failed to parse frontmatter in ${filePath}:`, err);
  }
  return { meta, body: bodyPart };
}

/**
 * Syncs Markdown prompt templates from `seeds/prompts/*.md` into the `prompts` collection.
 */
export async function seedPrompts(db: Db): Promise<void> {
  const now = new Date().toISOString();
  const promptsDir = path.join(getSeedsDir(), 'prompts');
  if (!fs.existsSync(promptsDir)) return;

  const col = db.collection('prompts');
  const files = fs.readdirSync(promptsDir).filter((f) => f.endsWith('.md'));
  const activeNames: string[] = [];

  for (const file of files) {
    const fullPath = path.join(promptsDir, file);
    const { meta, body } = parseMarkdownFrontmatter(fullPath);
    const name = path.basename(file, '.md').trim();
    activeNames.push(name);

    await col.updateOne(
      { name },
      {
        $set: {
          name,
          title: String(meta.title || meta.name || name),
          version: String(meta.version || '1.0'),
          description: String(meta.description || ''),
          content: body,
          updated_at: now,
        },
        $setOnInsert: {
          id: crypto.randomUUID(),
          created_at: now,
        },
      },
      { upsert: true }
    );
  }

  if (activeNames.length > 0) {
    await col.deleteMany({ name: { $nin: activeNames } });
  }
}

/**
 * Syncs built-in system skills from `seeds/skills/*.md` into the `skills` collection.
 */
export async function seedSkills(db: Db): Promise<void> {
  const now = new Date().toISOString();
  const skillsDir = path.join(getSeedsDir(), 'skills');
  if (!fs.existsSync(skillsDir)) return;

  const col = db.collection('skills');
  await col.deleteMany({ user_id: { $exists: false } });

  const files = fs.readdirSync(skillsDir).filter((f) => f.endsWith('.md'));
  const activeSystemNames: string[] = [];

  for (const file of files) {
    const fullPath = path.join(skillsDir, file);
    const { meta, body } = parseMarkdownFrontmatter(fullPath);
    const name = String(meta.name || path.basename(file, '.md')).trim();
    activeSystemNames.push(name);
    const title = String(meta.title || name);
    const category = String(
      meta.category ||
        (name.includes('signal') || name.includes('market')
          ? 'trading'
          : 'coding')
    );
    const description = String(meta.description || '');
    const triggers = Array.isArray(meta.triggers)
      ? meta.triggers
          .map((t: unknown) => String(t).trim().toLowerCase())
          .filter(Boolean)
      : [];

    const existingSys = await col.find({ name, is_system: true }).toArray();
    if (existingSys.length > 1) {
      for (const dup of existingSys.slice(1)) {
        await col.deleteOne({ _id: dup._id });
      }
    }

    await col.updateOne(
      { name, is_system: true },
      {
        $set: {
          user_id: 'system',
          name,
          title,
          category,
          description,
          triggers,
          content: body,
          is_public: true,
          is_system: true,
          updated_at: now,
        },
        $setOnInsert: {
          id: crypto.randomUUID(),
          created_at: now,
        },
      },
      { upsert: true }
    );
  }

  if (activeSystemNames.length > 0) {
    await col.deleteMany({
      is_system: true,
      name: { $nin: activeSystemNames },
    });
  }
}

/**
 * Seeds MCP servers from `seeds/mcp-servers.json` and `seeds/mcp-servers/*.json`.
 * System servers (`is_system: true`) sync config safely while preserving `id` & `created_at`.
 */
export async function seedDefaultMcpServers(db: Db): Promise<void> {
  const seeds = loadMcpServerSeeds();
  if (seeds.length === 0) return;

  const col = db.collection('mcp_servers');
  const now = new Date().toISOString();

  for (const item of seeds) {
    const configFields: Record<string, unknown> = {
      name: item.name,
      label: item.label,
      url: item.url,
      transport: item.transport,
      category: item.category,
      description: item.description,
      is_public: item.is_public,
      is_system: item.is_system,
      is_active: item.is_active,
      ...(item.headers ? { headers: item.headers } : {}),
      ...(item.user_id ? { user_id: item.user_id } : {}),
    };

    if (item.is_system) {
      const existing = await col
        .find({ name: item.name, is_system: true })
        .toArray();
      if (existing.length > 1) {
        for (const dup of existing.slice(1)) {
          await col.deleteOne({ _id: dup._id });
        }
      }

      await col.updateOne(
        { name: item.name, is_system: true },
        {
          $set: {
            ...configFields,
            updated_at: now,
          },
          $setOnInsert: {
            id: item.id || crypto.randomUUID(),
            created_at: now,
          },
        },
        { upsert: true }
      );
    } else {
      const targetUserId = item.user_id || 'default';
      await col.updateOne(
        { name: item.name, user_id: targetUserId, is_system: false },
        {
          $setOnInsert: {
            ...configFields,
            user_id: targetUserId,
            id: item.id || crypto.randomUUID(),
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true }
      );
    }
  }
}

/**
 * Seeds default automations from `seeds/automations.json` and `seeds/automations/*.json`
 * via `$setOnInsert` only so existing execution counters and user customizations remain intact.
 */
export async function seedDefaultAutomations(db: Db): Promise<void> {
  const seeds = loadAutomationSeeds();
  if (seeds.length === 0) return;

  const col = db.collection('automations');
  const now = new Date().toISOString();

  for (const item of seeds) {
    await col.updateOne(
      { slug: item.slug, user_id: item.user_id },
      {
        $setOnInsert: {
          ...item,
          execution_count: 0,
          last_executed_at: null,
          created_at: now,
          updated_at: now,
        },
      },
      { upsert: true }
    );
  }
}

/**
 * Seeds external service endpoints from `seeds/services.json` and `seeds/services/*.json`.
 * System services (`is_system: true`) sync config safely while preserving `id` & `created_at`,
 * and obsolete system services not present in active seeds are pruned.
 */
export async function seedDefaultServices(db: Db): Promise<void> {
  const seeds = loadServiceSeeds();
  if (seeds.length === 0) return;

  const col = db.collection('services');
  const now = new Date().toISOString();
  const activeSystemNames: string[] = [];

  for (const item of seeds) {
    if (item.is_system) {
      activeSystemNames.push(item.name);
    }

    const configFields: Record<string, unknown> = {
      name: item.name,
      label: item.label,
      url: item.url,
      timeout_ms: item.timeout_ms,
      description: item.description,
      is_system: item.is_system,
      is_active: item.is_active,
      ...(item.default_limit !== undefined
        ? { default_limit: item.default_limit }
        : {}),
    };

    if (item.is_system) {
      const existing = await col
        .find({ name: item.name, is_system: true })
        .toArray();
      if (existing.length > 1) {
        for (const dup of existing.slice(1)) {
          await col.deleteOne({ _id: dup._id });
        }
      }

      const updateDoc: Record<string, unknown> = {
        $set: {
          ...configFields,
          updated_at: now,
        },
        $setOnInsert: {
          id: item.id || crypto.randomUUID(),
          created_at: now,
        },
      };
      if (item.default_limit === undefined) {
        updateDoc.$unset = { default_limit: '' };
      }

      await col.updateOne(
        { name: item.name, is_system: true },
        updateDoc,
        { upsert: true }
      );
    } else {
      await col.updateOne(
        { name: item.name, is_system: false },
        {
          $setOnInsert: {
            ...configFields,
            id: item.id || crypto.randomUUID(),
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true }
      );
    }
  }

  if (activeSystemNames.length > 0) {
    await col.deleteMany({
      is_system: true,
      name: { $nin: activeSystemNames },
    });
  }
}

/**
 * Seeds model catalog entries from `seeds/models.json` and `seeds/models/*.json`,
 * guarantees the configured env default model exists and is flagged `is_default: true`,
 * and prunes obsolete system models not present in active seeds.
 */
export async function seedDefaultModels(db: Db): Promise<void> {
  const envDefaultModel = getDefaultModelId();
  const seeds = [...loadModelSeeds()];

  if (envDefaultModel && !seeds.some((s) => s.model_id === envDefaultModel)) {
    seeds.push({
      model_id: envDefaultModel,
      label: envDefaultModel,
      provider: 'openrouter',
      description: 'Environment default model',
      is_default: true,
      is_system: true,
      is_active: true,
    });
  }

  if (seeds.length === 0) return;

  const col = db.collection('models');
  const now = new Date().toISOString();
  const activeSystemModelIds: string[] = [];

  await col.updateMany(
    { is_system: true, model_id: { $ne: envDefaultModel } },
    { $set: { is_default: false } }
  );

  for (const item of seeds) {
    if (item.is_system) {
      activeSystemModelIds.push(item.model_id);
    }
    const isDefault = item.model_id === envDefaultModel;
    const configFields: Record<string, unknown> = {
      model_id: item.model_id,
      label: item.label,
      provider: 'openrouter',
      description: item.description,
      is_default: item.is_system ? isDefault : false,
      is_system: item.is_system,
      is_active: item.is_active,
      ...(item.user_id ? { user_id: item.user_id } : {}),
    };

    if (item.is_system) {
      const existing = await col
        .find({ model_id: item.model_id, is_system: true })
        .toArray();
      if (existing.length > 1) {
        for (const dup of existing.slice(1)) {
          await col.deleteOne({ _id: dup._id });
        }
      }

      await col.updateOne(
        { model_id: item.model_id, is_system: true },
        {
          $set: {
            ...configFields,
            updated_at: now,
          },
          $setOnInsert: {
            id: item.id || crypto.randomUUID(),
            created_at: now,
          },
        },
        { upsert: true }
      );
    } else {
      const targetUserId = item.user_id || 'default';
      await col.updateOne(
        { model_id: item.model_id, user_id: targetUserId, is_system: false },
        {
          $setOnInsert: {
            ...configFields,
            user_id: targetUserId,
            id: item.id || crypto.randomUUID(),
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true }
      );
    }
  }

  if (activeSystemModelIds.length > 0) {
    await col.deleteMany({
      is_system: true,
      model_id: { $nin: activeSystemModelIds },
    });
  }
}

/**
 * Runs all initial seeders (prompts, skills, MCP servers, services, models, automations) independently.
 */
export async function seedInitialData(db: Db): Promise<void> {
  const steps: Array<{ name: string; run: (database: Db) => Promise<void> }> = [
    { name: 'Prompts', run: seedPrompts },
    { name: 'Skills', run: seedSkills },
    { name: 'MCP servers', run: seedDefaultMcpServers },
    { name: 'Services', run: seedDefaultServices },
    { name: 'Models', run: seedDefaultModels },
    { name: 'Automations', run: seedDefaultAutomations },
  ];

  for (const step of steps) {
    try {
      await step.run(db);
    } catch (err) {
      console.warn(`${step.name} seed warning:`, err);
    }
  }
}
