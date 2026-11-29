import crypto from 'crypto';
import { appConfig } from '../config/env';
import { getDb, utcNowIso } from './connection';
import type { AgentUsageSummary } from '../../llm/types';

export interface AutomationRecord {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string;
  system_prompt?: string;
  custom_rules?: string;
  allowed_tools: string[];
  active_skills: string[];
  model?: string;
  fallback_models?: string[];
  temperature?: number;
  output_mode: 'json' | 'text' | 'full';
  require_approval: boolean;
  schedule_cron?: string;
  schedule_prompt?: string;
  plugins?: string[];
  is_active: boolean;
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

function normalizeAutomationDoc(doc: Record<string, any>): AutomationRecord {
  const { _id, ...rest } = doc;
  return {
    ...rest,
    id: rest.id || String(_id),
    allowed_tools: Array.isArray(rest.allowed_tools) ? rest.allowed_tools : [],
    active_skills: Array.isArray(rest.active_skills) ? rest.active_skills : [],
    fallback_models: Array.isArray(rest.fallback_models) ? rest.fallback_models : undefined,
    require_approval: rest.require_approval === true,
    schedule_cron:
      typeof rest.schedule_cron === 'string' && rest.schedule_cron.trim()
        ? rest.schedule_cron.trim()
        : undefined,
    schedule_prompt:
      typeof rest.schedule_prompt === 'string' && rest.schedule_prompt.trim()
        ? rest.schedule_prompt.trim()
        : undefined,
    plugins: Array.isArray(rest.plugins) ? rest.plugins : undefined,
  } as AutomationRecord;
}

export class AutomationRepository {
  static async listAutomations(userId = 'default', limit = 100): Promise<AutomationRecord[]> {
    const db = await getDb();
    const clampedLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
    const docs = await db
      .collection('automations')
      .find({
        $or: [{ user_id: userId }, { user_id: 'default' }],
      })
      .sort({ created_at: -1 })
      .limit(clampedLimit)
      .toArray();

    return docs.map((doc) => normalizeAutomationDoc(doc));
  }

  static async listScheduledAutomations(): Promise<AutomationRecord[]> {
    const db = await getDb();
    const docs = await db
      .collection('automations')
      .find({
        is_active: true,
        schedule_cron: { $exists: true, $nin: ['', null] },
      })
      .toArray();

    return docs
      .map((doc) => normalizeAutomationDoc(doc))
      .filter((item) => Boolean(item.schedule_cron));
  }

  static async getAutomation(idOrSlug: string, userId?: string): Promise<AutomationRecord | null> {
    const db = await getDb();
    const query: Record<string, any> = {
      $or: [{ id: idOrSlug }, { slug: idOrSlug }],
    };
    if (userId) {
      query.$and = [{ $or: [{ user_id: userId }, { user_id: 'default' }] }];
    }

    const doc = await db.collection('automations').findOne(query);
    if (!doc) return null;
    return normalizeAutomationDoc(doc);
  }

  static async createAutomation(
    data: Partial<AutomationRecord>,
    userId = 'default'
  ): Promise<AutomationRecord> {
    const db = await getDb();
    const now = utcNowIso();
    const cleanName = String(data.name || 'New Automation').trim();
    const cleanSlug = String(
      data.slug ||
        cleanName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
    )
      .trim()
      .toLowerCase();

    const cleanScheduleCron =
      typeof data.schedule_cron === 'string' && data.schedule_cron.trim()
        ? data.schedule_cron.trim()
        : undefined;
    const cleanSchedulePrompt =
      typeof data.schedule_prompt === 'string' && data.schedule_prompt.trim()
        ? data.schedule_prompt.trim()
        : undefined;
    const cleanFallbackModels = Array.isArray(data.fallback_models)
      ? data.fallback_models.map((item) => String(item).trim()).filter(Boolean)
      : undefined;
    const cleanPlugins = Array.isArray(data.plugins)
      ? data.plugins.map((item) => String(item).trim()).filter(Boolean)
      : undefined;

    const record: AutomationRecord = {
      id: `auto_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      user_id: (userId || 'default').trim() || 'default',
      name: cleanName,
      slug: cleanSlug,
      description: String(data.description || '').trim(),
      system_prompt: data.system_prompt || undefined,
      custom_rules: data.custom_rules || undefined,
      allowed_tools: Array.isArray(data.allowed_tools) ? data.allowed_tools : [],
      active_skills: Array.isArray(data.active_skills) ? data.active_skills : [],
      model: data.model || undefined,
      ...(cleanFallbackModels && cleanFallbackModels.length > 0
        ? { fallback_models: cleanFallbackModels }
        : {}),
      temperature: typeof data.temperature === 'number' ? data.temperature : 0.3,
      output_mode: data.output_mode || 'json',
      require_approval: data.require_approval === true,
      ...(cleanScheduleCron ? { schedule_cron: cleanScheduleCron } : {}),
      ...(cleanSchedulePrompt ? { schedule_prompt: cleanSchedulePrompt } : {}),
      ...(cleanPlugins !== undefined ? { plugins: cleanPlugins } : {}),
      is_active: data.is_active ?? true,
      execution_count: 0,
      last_executed_at: null,
      created_at: now,
      updated_at: now,
    };

    await db.collection('automations').insertOne({ ...record });
    return record;
  }

  static async updateAutomation(
    id: string,
    data: Partial<AutomationRecord>,
    userId = 'default'
  ): Promise<AutomationRecord | null> {
    const db = await getDb();
    const now = utcNowIso();
    const updateFields: Record<string, any> = {
      updated_at: now,
    };

    if (data.name !== undefined) updateFields.name = String(data.name).trim();
    if (data.slug !== undefined)
      updateFields.slug = String(data.slug)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    if (data.description !== undefined) updateFields.description = String(data.description).trim();
    if (data.system_prompt !== undefined) updateFields.system_prompt = data.system_prompt;
    if (data.custom_rules !== undefined) updateFields.custom_rules = data.custom_rules;
    if (Array.isArray(data.allowed_tools)) updateFields.allowed_tools = data.allowed_tools;
    if (Array.isArray(data.active_skills)) updateFields.active_skills = data.active_skills;
    if (data.model !== undefined) updateFields.model = data.model;
    if (Array.isArray(data.fallback_models)) {
      updateFields.fallback_models = data.fallback_models
        .map((item) => String(item).trim())
        .filter(Boolean);
    }
    if (typeof data.temperature === 'number') updateFields.temperature = data.temperature;
    if (data.output_mode !== undefined) updateFields.output_mode = data.output_mode;
    if (typeof data.require_approval === 'boolean')
      updateFields.require_approval = data.require_approval;
    if (data.schedule_cron !== undefined)
      updateFields.schedule_cron = String(data.schedule_cron || '').trim();
    if (data.schedule_prompt !== undefined)
      updateFields.schedule_prompt = String(data.schedule_prompt || '').trim();
    if (Array.isArray(data.plugins)) {
      updateFields.plugins = data.plugins.map((item) => String(item).trim()).filter(Boolean);
    }
    if (data.is_active !== undefined) updateFields.is_active = Boolean(data.is_active);

    const cleanUser = (userId || 'default').trim() || 'default';
    const isAdmin = appConfig.security.adminUsers.includes(cleanUser.toLowerCase());
    const ownerFilter = isAdmin
      ? { $or: [{ user_id: cleanUser }, { user_id: 'default' }] }
      : { user_id: cleanUser };

    await db.collection('automations').updateOne(
      {
        $and: [{ $or: [{ id }, { slug: id }] }, ownerFilter],
      },
      { $set: updateFields }
    );

    return this.getAutomation(id, cleanUser);
  }

  static async deleteAutomation(id: string, userId = 'default'): Promise<boolean> {
    const db = await getDb();
    const cleanUser = (userId || 'default').trim() || 'default';
    const isAdmin = appConfig.security.adminUsers.includes(cleanUser.toLowerCase());
    const ownerFilter = isAdmin
      ? { $or: [{ user_id: cleanUser }, { user_id: 'default' }] }
      : { user_id: cleanUser };

    const res = await db.collection('automations').deleteOne({
      $and: [{ $or: [{ id }, { slug: id }] }, ownerFilter],
    });
    return res.deletedCount > 0;
  }

  static async incrementExecution(id: string): Promise<void> {
    const db = await getDb();
    const now = utcNowIso();
    await db.collection('automations').updateOne(
      { $or: [{ id }, { slug: id }] },
      {
        $inc: { execution_count: 1 },
        $set: { last_executed_at: now },
      }
    );
  }
}

export type AutomationTriggerSource = 'webhook' | 'manual' | 'cron';
export type AutomationRunStatus = 'success' | 'skipped' | 'error';

export interface AutomationRunRecord {
  id: string;
  automation_id: string;
  automation_slug: string;
  user_id: string;
  session_id: string;
  trigger_source: AutomationTriggerSource;
  status: AutomationRunStatus;
  prompt_preview: string;
  decision?: string;
  output_preview?: string;
  usage?: AgentUsageSummary;
  duration_ms: number;
  error?: string;
  created_at: string;
}

export type CreateAutomationRunInput = Omit<AutomationRunRecord, 'id' | 'created_at'>;

function previewRunText(value: string | undefined, maxLen: number): string {
  const clean = (value || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 3))}...`;
}

/**
 * Persists and queries automation execution audit records per user.
 */
export class AutomationRunsRepository {
  static async recordRun(input: CreateAutomationRunInput): Promise<AutomationRunRecord> {
    const db = await getDb();
    const record: AutomationRunRecord = {
      id: `run_${crypto.randomUUID().slice(0, 12)}`,
      automation_id: input.automation_id,
      automation_slug: input.automation_slug,
      user_id: (input.user_id || 'default').trim() || 'default',
      session_id: input.session_id,
      trigger_source: input.trigger_source,
      status: input.status,
      prompt_preview: previewRunText(input.prompt_preview, 280),
      ...(input.decision ? { decision: input.decision } : {}),
      ...(input.output_preview
        ? { output_preview: previewRunText(input.output_preview, 500) }
        : {}),
      ...(input.usage ? { usage: input.usage } : {}),
      duration_ms: Math.max(0, Math.round(input.duration_ms || 0)),
      ...(input.error ? { error: previewRunText(input.error, 400) } : {}),
      created_at: utcNowIso(),
    };

    await db.collection('automation_runs').insertOne({ ...record });
    return record;
  }

  static async listRuns(
    automationIdOrSlug: string,
    userId = 'default',
    limit = 25
  ): Promise<AutomationRunRecord[]> {
    const db = await getDb();
    const effectiveUserId = (userId || 'default').trim() || 'default';
    const clampedLimit = Math.max(1, Math.min(100, Math.floor(limit || 25)));

    const docs = await db
      .collection('automation_runs')
      .find(
        {
          user_id: effectiveUserId,
          $or: [{ automation_id: automationIdOrSlug }, { automation_slug: automationIdOrSlug }],
        },
        { projection: { _id: 0 } }
      )
      .sort({ created_at: -1 })
      .limit(clampedLimit)
      .toArray();

    return docs as unknown as AutomationRunRecord[];
  }
}
