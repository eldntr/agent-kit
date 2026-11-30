import type { AutomationRecord } from '../../../infra/db/automation-repo';
import { ServicesRepository } from '../../../infra/db/catalog-repo';
import { assertSafeOutboundUrl } from '../../../infra/security/ssrf';

const BLOCKED_WEBHOOK_SERVICES = new Set(['sandbox', 'serp']);

export interface AutomationPostPluginContext {
  automation: AutomationRecord;
  prompt: string;
  body: Record<string, any>;
  sessionId: string;
  parsedResult: any;
  finalAnswer: string;
}

export interface WebhookDispatchResult {
  target: string;
  dispatched: boolean;
  status_code?: number;
  record_id?: string | number | null;
  response?: Record<string, any>;
  error?: string;
}

export interface PostPluginResult {
  dispatches: WebhookDispatchResult[];
}

export type AutomationPostPluginHandler = (
  ctx: AutomationPostPluginContext
) => Promise<WebhookDispatchResult | null>;

const customPostPluginHandlers = new Map<string, AutomationPostPluginHandler>();

/**
 * Registers a custom in-process post-execution automation plugin handler.
 */
export function registerAutomationPostPlugin(
  name: string,
  handler: AutomationPostPluginHandler
): void {
  const clean = name.trim();
  if (!clean) {
    throw new Error('Automation plugin name cannot be empty.');
  }
  customPostPluginHandlers.set(clean, handler);
}

/**
 * Removes a previously registered post-execution automation plugin handler.
 */
export function unregisterAutomationPostPlugin(name: string): void {
  customPostPluginHandlers.delete(name.trim());
}

/**
 * Resolves active plugin hooks strictly from `automation.plugins` and optional per-request triggers.
 */
export function resolveAutomationPlugins(
  automation: AutomationRecord,
  body: Record<string, any> = {}
): Set<string> {
  const active = new Set<string>();

  if (Array.isArray(automation.plugins)) {
    for (const pluginName of automation.plugins) {
      if (typeof pluginName === 'string' && pluginName.trim()) {
        active.add(pluginName.trim());
      }
    }
  }

  const webhookUrl =
    typeof body.webhook_url === 'string'
      ? body.webhook_url.trim()
      : typeof body.callback_url === 'string'
        ? body.callback_url.trim()
        : '';
  if (webhookUrl) {
    active.add(`webhook:${webhookUrl}`);
  }

  const dispatchService =
    typeof body.dispatch_service === 'string' ? body.dispatch_service.trim() : '';
  if (dispatchService) {
    active.add(
      dispatchService.startsWith('webhook:') ? dispatchService : `webhook:${dispatchService}`
    );
  }

  return active;
}

async function dispatchGenericWebhook(
  target: string,
  ctx: AutomationPostPluginContext,
  dnsLookup?: Parameters<typeof assertSafeOutboundUrl>[1] extends infer O
    ? O extends { dnsLookup?: infer D }
      ? D
      : never
    : never
): Promise<WebhookDispatchResult> {
  let endpoint = '';
  let timeoutMs = 10000;

  if (/^https?:\/\//i.test(target)) {
    try {
      const safeUrl = await assertSafeOutboundUrl(target, dnsLookup ? { dnsLookup } : undefined);
      endpoint = safeUrl.toString();
    } catch (err: unknown) {
      return {
        target,
        dispatched: false,
        error: err instanceof Error ? err.message : 'Blocked unsafe webhook URL',
      };
    }
  } else {
    const cleanTarget = target.trim().toLowerCase();
    if (BLOCKED_WEBHOOK_SERVICES.has(cleanTarget)) {
      return {
        target,
        dispatched: false,
        error: `Service '${target}' cannot be invoked as a webhook sink`,
      };
    }
    const service = await ServicesRepository.getService(target);
    if (!service || !service.url) {
      return {
        target,
        dispatched: false,
        error: `Service '${target}' is not configured`,
      };
    }
    endpoint = service.url;
    if (typeof service.timeout_ms === 'number' && service.timeout_ms > 0) {
      timeoutMs = service.timeout_ms;
    }
  }

  const structuredPayload =
    ctx.parsedResult && typeof ctx.parsedResult === 'object' && !Array.isArray(ctx.parsedResult)
      ? ctx.parsedResult
      : {};

  const payload: Record<string, any> = {
    ...structuredPayload,
    automation_id: ctx.automation.id,
    automation_slug: ctx.automation.slug,
    automation_name: ctx.automation.name,
    session_id: ctx.sessionId,
    report: ctx.finalAnswer,
    raw_input: {
      raw_text: ctx.prompt,
      ...(ctx.body.metadata !== undefined ? { metadata: ctx.body.metadata } : {}),
    },
  };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      return {
        target,
        dispatched: false,
        status_code: res.status,
        error: `HTTP ${res.status}`,
      };
    }

    return {
      target,
      dispatched: true,
      status_code: res.status,
      record_id: data?.record_id ?? data?.id ?? null,
      response: data,
    };
  } catch (err: any) {
    return {
      target,
      dispatched: false,
      error: err?.message || 'Webhook dispatch failed',
    };
  }
}

/**
 * Runs generic registered plugin handlers and configured `webhook:<service|url>` dispatchers.
 * Skills or callers can opt out cleanly via `skip_dispatch: true`.
 */
export async function runAutomationPostPlugins(
  params: {
    plugins: Set<string>;
    dnsLookup?: (
      hostname: string,
      options: { all: true }
    ) => Promise<Array<{ address: string; family: number }>>;
  } & AutomationPostPluginContext
): Promise<PostPluginResult> {
  const { plugins, dnsLookup, ...ctx } = params;

  if (
    plugins.size === 0 ||
    ctx.body.skip_dispatch === true ||
    ctx.parsedResult?.skip_dispatch === true
  ) {
    return { dispatches: [] };
  }

  const dispatches: WebhookDispatchResult[] = [];

  for (const pluginName of plugins) {
    const customHandler = customPostPluginHandlers.get(pluginName);
    if (customHandler) {
      const outcome = await customHandler(ctx);
      if (outcome) dispatches.push(outcome);
      continue;
    }

    if (pluginName.startsWith('webhook:')) {
      const target = pluginName.slice('webhook:'.length).trim();
      if (!target) continue;
      const result = await dispatchGenericWebhook(target, ctx, dnsLookup);
      dispatches.push(result);
    }
  }

  return { dispatches };
}
