import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export type ValidationOutcome<T> = { ok: true; data: T } | { ok: false; error: string };

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Validates that an identifier (sessionId, userId, slug, etc.) contains only safe characters
 * with no path separators, dot segments, or control characters.
 */
export function isSafeIdentifier(value: string): boolean {
  const clean = String(value || '').trim();
  return SAFE_ID_RE.test(clean);
}

/**
 * Sanitizes a user- or sandbox-supplied filename and rejects dot segments (`..`, `.`),
 * hidden dotfiles, empty names, or overly long filenames.
 */
export function sanitizeFilename(raw: string): string | null {
  const normalized = String(raw || '')
    .trim()
    .replace(/\\/g, '/');
  const base = normalized.split('/').pop()?.trim() || '';
  if (!base || base === '.' || base === '..' || base.startsWith('.')) {
    return null;
  }
  const safe = base.replace(/[^a-zA-Z0-9_.-]/g, '_');
  if (!safe || safe === '.' || safe === '..' || safe.startsWith('.') || safe.length > 128) {
    return null;
  }
  return safe;
}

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

const safeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine(isSafeIdentifier, 'Identifier contains invalid characters');

const customMcpInputSchema = z.object({
  id: z.string().max(128).optional(),
  name: z.string().trim().min(1).max(120),
  label: z.string().max(160).optional(),
  url: z.string().trim().min(1).max(2048),
  transport: z.enum(['sse', 'streamable_http', 'http']).optional(),
  description: z.string().max(1000).optional(),
  category: z.string().max(64).optional(),
  headers: z.record(z.string(), z.string().max(4096)).optional(),
  is_public: z.boolean().optional(),
  is_system: z.boolean().optional(),
  is_active: z.boolean().optional(),
  is_custom: z.boolean().optional(),
  tools_preview: z.array(z.string().max(160)).max(200).optional(),
});

const chatAttachmentSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    mime_type: z.string().max(120).optional(),
    data_url: z.string().max(6_000_000).optional(),
    text_content: z.string().max(500_000).optional(),
  })
  .refine(
    (att) => att.data_url !== undefined || att.text_content !== undefined,
    'Attachment must include data_url or text_content'
  );

export const chatStreamSchema = z.object({
  user_id: z.string().max(128).optional(),
  session_id: safeIdSchema.optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string().max(200_000),
      })
    )
    .min(1, 'At least one message is required')
    .max(100, 'Too many messages in payload'),
  active_skills: z.array(z.string().max(120)).max(50).optional(),
  custom_rules: z.string().max(20_000).optional(),
  extra_context: z.string().max(50_000).optional(),
  custom_mcps: z.array(customMcpInputSchema).max(20).optional(),
  system_prompt: z.string().max(40_000).optional(),
  model: z.string().trim().max(160).optional(),
  fallback_models: z.array(z.string().trim().max(160)).max(10).optional(),
  temperature: z.number().min(0).max(2).optional(),
  approval_mode: z.enum(['off', 'side_effects', 'all']).optional(),
  attachments: z.array(chatAttachmentSchema).max(10).optional(),
  max_iterations: z.number().int().min(1).max(50).optional(),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username dan password wajib diisi').max(120),
  password: z.string().min(1, 'Username dan password wajib diisi').max(256),
});

export const registerSchema = z.object({
  username: z.string().trim().min(3, 'Username minimal 3 karakter').max(64),
  password: z.string().min(8, 'Password minimal 8 karakter').max(256),
  name: z.string().max(120).optional(),
  email: z.string().max(200).optional(),
});

export const createApiKeySchema = z.object({
  user_id: z.string().max(128).optional(),
  name: z.string().trim().min(1, 'API key name is required').max(120),
  scopes: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  expires_in_days: z.number().int().min(1).max(3650).optional(),
});

export const approvalDecisionSchema = z.object({
  user_id: z.string().max(128).optional(),
  approved: z.boolean(),
  note: z.string().max(500).optional(),
});

export const createAutomationSchema = z.object({
  user_id: z.string().max(128).optional(),
  name: z.string().trim().min(1, 'Nama otomasi wajib diisi').max(160),
  slug: z.string().max(160).optional(),
  description: z.string().max(2000).optional(),
  system_prompt: z.string().max(40_000).optional(),
  custom_rules: z.string().max(20_000).optional(),
  allowed_tools: z.array(z.string().max(120)).max(100).optional(),
  active_skills: z.array(z.string().max(120)).max(50).optional(),
  model: z.string().max(160).optional(),
  fallback_models: z.array(z.string().max(160)).max(10).optional(),
  temperature: z.number().min(0).max(2).optional(),
  output_mode: z.enum(['json', 'text', 'full']).optional(),
  require_approval: z.boolean().optional(),
  schedule_cron: z.string().max(120).optional(),
  schedule_prompt: z.string().max(10_000).optional(),
  plugins: z.array(z.string().max(512)).max(20).optional(),
  is_active: z.boolean().optional(),
});

export const updateAutomationSchema = createAutomationSchema.partial();

export const triggerAutomationSchema = z.object({
  user_id: z.string().max(128).optional(),
  session_id: safeIdSchema.optional(),
  prompt: z.string().max(100_000).optional(),
  message: z.string().max(100_000).optional(),
  input: z.string().max(100_000).optional(),
  alert: z.string().max(100_000).optional(),
  text: z.string().max(100_000).optional(),
  trigger_source: z.enum(['manual', 'webhook']).optional(),
  model: z.string().max(160).optional(),
  fallback_models: z.array(z.string().max(160)).max(10).optional(),
  temperature: z.number().min(0).max(2).optional(),
  skills: z.array(z.string().max(120)).max(50).optional(),
  system_prompt: z.string().max(40_000).optional(),
  custom_rules: z.string().max(20_000).optional(),
  approval_mode: z.enum(['off', 'side_effects', 'all']).optional(),
  webhook_url: z.string().max(2048).optional(),
  callback_url: z.string().max(2048).optional(),
  dispatch_service: z.string().max(120).optional(),
  skip_dispatch: z.boolean().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const createSessionSchema = z.object({
  user_id: z.string().max(128).optional(),
  title: z.string().max(200).optional(),
  id: safeIdSchema.optional(),
  model: z.string().max(160).optional(),
});

export const updateSessionSchema = z.object({
  user_id: z.string().max(128).optional(),
  model: z.string().trim().min(1).max(160).optional(),
  title: z.string().trim().min(1).max(200).optional(),
});

export const saveSessionFileSchema = z.object({
  user_id: z.string().max(128).optional(),
  filename: z.string().trim().min(1, 'Filename is required').max(128),
  content: z.string().max(5_242_880, 'File content exceeds 5MB limit'),
  encoding: z.enum(['utf8', 'base64']).optional(),
  file_type: z.enum(['csv', 'json', 'txt', 'png', 'other']).optional(),
  summary: z.string().max(500).optional(),
});

export const saveMemorySchema = z.object({
  user_id: z.string().max(128).optional(),
  content: z.string().trim().min(1, 'Memory content is required').max(4000),
  category: z.string().max(64).optional(),
  tags: z.array(z.string().max(64)).max(20).optional(),
});

export const saveModelSchema = z.object({
  user_id: z.string().max(128).optional(),
  model_id: z.string().trim().min(1, 'Model ID is required').max(160),
  label: z.string().max(160).optional(),
  description: z.string().max(500).optional(),
});

export const verifyModelSchema = z.object({
  user_id: z.string().max(128).optional(),
  model: z.string().trim().min(1, 'Model ID is required').max(256),
});

export const createMcpServerSchema = z.object({
  user_id: z.string().max(128).optional(),
  name: z.string().trim().min(1, 'MCP server name is required').max(120),
  label: z.string().max(160).optional(),
  url: z.string().trim().min(1, 'MCP endpoint URL is required').max(2048),
  transport: z.enum(['sse', 'streamable_http', 'http']).optional(),
  description: z.string().max(1000).optional(),
  category: z.string().max(64).optional(),
  headers: z.record(z.string(), z.string().max(4096)).optional(),
  is_public: z.boolean().optional(),
});

export const verifyMcpServerSchema = z.object({
  user_id: z.string().max(128).optional(),
  server: z.object({
    name: z.string().max(120).optional(),
    label: z.string().max(160).optional(),
    url: z.string().trim().min(1, 'Server endpoint URL is required').max(2048),
    transport: z.string().max(40).optional(),
    headers: z.record(z.string(), z.string().max(4096)).optional(),
    category: z.string().max(64).optional(),
    is_public: z.boolean().optional(),
    description: z.string().max(1000).optional(),
  }),
});

export const savePromptSchema = z.object({
  user_id: z.string().max(128).optional(),
  name: z
    .string()
    .trim()
    .min(1, 'Prompt name is required')
    .max(120)
    .refine(isSafeIdentifier, 'Invalid prompt name'),
  content: z.string().max(100_000),
});

export const createSkillSchema = z.object({
  user_id: z.string().max(128).optional(),
  name: z.string().trim().min(1, 'Skill name is required').max(120),
  title: z.string().max(200).optional(),
  category: z.string().max(64).optional(),
  description: z.string().max(1000).optional(),
  triggers: z.array(z.string().max(120)).max(50).optional(),
  content: z.string().min(1, 'Skill SOP content is required').max(100_000),
  is_public: z.boolean().optional(),
});

export const updateSkillSchema = z.object({
  user_id: z.string().max(128).optional(),
  title: z.string().max(200).optional(),
  category: z.string().max(64).optional(),
  description: z.string().max(1000).optional(),
  triggers: z.array(z.string().max(120)).max(50).optional(),
  content: z.string().min(1).max(100_000).optional(),
  is_public: z.boolean().optional(),
});
