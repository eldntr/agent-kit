import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export type ValidationOutcome<T> = { ok: true; data: T } | { ok: false; error: string };

export function validateBody<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  rawBody: unknown
): ValidationOutcome<z.infer<TSchema>> {
  const parsed = schema.safeParse(rawBody);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }

  const firstIssue = parsed.error.issues[0];
  const pathPrefix =
    firstIssue && firstIssue.path.length > 0 ? `${firstIssue.path.join('.')}: ` : '';
  const message = firstIssue ? `${pathPrefix}${firstIssue.message}` : 'Invalid request payload';
  return { ok: false, error: message };
}

export async function parseJsonBody<TSchema extends z.ZodTypeAny>(
  req: NextRequest,
  schema: TSchema
): Promise<{ ok: true; data: z.infer<TSchema> } | { ok: false; response: NextResponse }> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 }),
    };
  }

  const validated = validateBody(schema, rawBody);
  if (!validated.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: validated.error }, { status: 400 }),
    };
  }

  return { ok: true, data: validated.data };
}

// ==================== Shared Route Schemas ====================

export const loginSchema = z
  .object({
    username: z.string().trim().min(1, 'Username dan password wajib diisi'),
    password: z.string().min(1, 'Username dan password wajib diisi'),
  })
  .passthrough();

export const registerSchema = z
  .object({
    username: z.string().trim().min(1, 'Username dan password wajib diisi'),
    password: z.string().min(1, 'Username dan password wajib diisi'),
    name: z.string().optional(),
    email: z.string().optional(),
  })
  .passthrough();

export const createApiKeySchema = z
  .object({
    user_id: z.string().optional(),
    name: z.string().trim().min(1, 'API key name is required').max(120),
    scopes: z.array(z.string()).optional(),
  })
  .passthrough();

export const approvalDecisionSchema = z
  .object({
    user_id: z.string().optional(),
    approved: z.boolean(),
    note: z.string().max(500).optional(),
  })
  .passthrough();

export const createAutomationSchema = z
  .object({
    user_id: z.string().optional(),
    name: z.string().trim().min(1, 'Nama otomasi wajib diisi').max(160),
    slug: z.string().optional(),
    description: z.string().optional(),
    system_prompt: z.string().optional(),
    custom_rules: z.string().optional(),
    allowed_tools: z.array(z.string()).optional(),
    active_skills: z.array(z.string()).optional(),
    model: z.string().optional(),
    fallback_models: z.array(z.string()).optional(),
    temperature: z.number().min(0).max(2).optional(),
    output_mode: z.enum(['json', 'text', 'full']).optional(),
    require_approval: z.boolean().optional(),
    schedule_cron: z.string().optional(),
    schedule_prompt: z.string().optional(),
    plugins: z.array(z.string()).optional(),
    is_active: z.boolean().optional(),
  })
  .passthrough();

export const triggerAutomationSchema = z
  .object({
    user_id: z.string().optional(),
    prompt: z.string().optional(),
    message: z.string().optional(),
    input: z.string().optional(),
    alert: z.string().optional(),
    text: z.string().optional(),
    trigger_source: z.enum(['manual', 'webhook']).optional(),
  })
  .passthrough();

export const createSessionSchema = z
  .object({
    user_id: z.string().optional(),
    title: z.string().max(200).optional(),
    id: z.string().max(128).optional(),
    model: z.string().max(160).optional(),
  })
  .passthrough();

export const saveMemorySchema = z
  .object({
    user_id: z.string().optional(),
    content: z.string().trim().min(1, 'Memory content is required').max(4000),
    category: z.string().max(64).optional(),
    tags: z.array(z.string()).optional(),
  })
  .passthrough();

export const saveModelSchema = z
  .object({
    user_id: z.string().optional(),
    model_id: z.string().trim().min(1, 'Model ID is required').max(160),
    label: z.string().max(160).optional(),
    description: z.string().max(500).optional(),
  })
  .passthrough();

export const createSkillSchema = z
  .object({
    user_id: z.string().optional(),
    name: z.string().trim().min(1, 'Skill name is required').max(120),
    title: z.string().max(200).optional(),
    category: z.string().max(64).optional(),
    description: z.string().max(1000).optional(),
    triggers: z.array(z.string()).optional(),
    content: z.string().min(1, 'Skill SOP content is required'),
    is_public: z.boolean().optional(),
  })
  .passthrough();
