import type { ApprovalMode } from '../../../agent/policy/approval-policy';
import { streamAgentChat } from '../../../agent/orchestrator';
import type { AgentUsageSummary, ChatStreamPayload } from '../../../agent/types';
import {
  AutomationRepository,
  AutomationRunsRepository,
  type AutomationRecord,
  type AutomationTriggerSource,
} from '../../../infra/db/automation-repo';
import { ChatSessionRepository } from '../../../infra/db/chat-repo';
import { isSafeIdentifier } from '../../../shared';
import { createDefaultAgentRuntimePorts } from '../../wiring/agent-runtime';
import { resolveAutomationPlugins, runAutomationPostPlugins } from './plugins';

export interface ExecuteAutomationParams {
  automation: AutomationRecord;
  prompt: string;
  userId: string;
  triggerSource: AutomationTriggerSource;
  body?: Record<string, any>;
  signal?: AbortSignal;
}

export function extractStructuredJson(answer: string): any {
  const codeBlockMatch = answer.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = codeBlockMatch ? codeBlockMatch[1].trim() : '';

  if (
    candidate &&
    ((candidate.startsWith('{') && candidate.endsWith('}')) ||
      (candidate.startsWith('[') && candidate.endsWith(']')))
  ) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Fallback to raw trailing JSON scan
    }
  }

  const rawMatch = answer.match(/(?:^|\n)\s*(?:json\s*)?([{[][\s\S]*?[}\]])\s*$/i);
  if (rawMatch) {
    try {
      return JSON.parse(rawMatch[1].trim());
    } catch {
      return null;
    }
  }

  return null;
}

function resolveAutomationApprovalMode(
  automation: AutomationRecord,
  body: Record<string, any>
): ApprovalMode {
  const explicit = body.approval_mode;
  if (explicit === 'off' || explicit === 'side_effects' || explicit === 'all') {
    return explicit;
  }
  return automation.require_approval ? 'side_effects' : 'off';
}

/**
 * Executes an automation recipe end-to-end (agent stream -> post plugins -> run history).
 * Lives in the server use-cases layer above both `agent/` and `infra/` modules.
 */
export async function executeAutomationRun(
  params: ExecuteAutomationParams
): Promise<Record<string, any>> {
  const startTime = Date.now();
  const body = params.body || {};
  const auto = params.automation;
  const prompt = String(params.prompt || '').trim();
  const effUserId = (params.userId || auto.user_id || 'default').trim() || 'default';

  const cleanPromptPreview = prompt.replace(/\n/g, ' ').slice(0, 42);
  const sessionTitle = `⚡ [${auto.name}] ${cleanPromptPreview}`;
  const requestedSessionId = typeof body.session_id === 'string' ? body.session_id.trim() : '';
  if (requestedSessionId && !isSafeIdentifier(requestedSessionId)) {
    throw new Error('Invalid session_id format');
  }
  const sessionId =
    requestedSessionId || `auto_${auto.slug.replace(/[^a-z0-9_-]/g, '_')}_${Date.now()}`;

  const plugins = resolveAutomationPlugins(auto, body);

  try {
    const effectiveModel =
      (typeof body.model === 'string' && body.model.trim()) || auto.model?.trim() || undefined;

    const effectiveFallbackModels = Array.isArray(body.fallback_models)
      ? body.fallback_models
      : Array.isArray(auto.fallback_models)
        ? auto.fallback_models
        : undefined;

    await ChatSessionRepository.ensureSession(sessionId, sessionTitle, effUserId, {
      automation_id: auto.id,
      automation_slug: auto.slug,
      automation_name: auto.name,
      trigger_source: body.metadata?.source || params.triggerSource,
      ...(effectiveModel ? { model: effectiveModel } : {}),
    });

    const effectiveSystemPrompt = body.system_prompt || auto.system_prompt;
    const effectiveCustomRules = [auto.custom_rules, body.custom_rules]
      .filter(Boolean)
      .join('\n\n');

    const effectiveSkills = Array.isArray(body.skills)
      ? body.skills
      : auto.active_skills && auto.active_skills.length > 0
        ? auto.active_skills
        : undefined;

    const effectiveTemp =
      typeof body.temperature === 'number'
        ? body.temperature
        : typeof auto.temperature === 'number'
          ? auto.temperature
          : 0.2;

    const effectiveApprovalMode = resolveAutomationApprovalMode(auto, body);

    const chatPayload: ChatStreamPayload = {
      messages: [{ role: 'user', content: prompt }],
      session_id: sessionId,
      user_id: effUserId,
      system_prompt: effectiveSystemPrompt,
      custom_rules: effectiveCustomRules || undefined,
      active_skills: effectiveSkills,
      allowed_tools:
        Array.isArray(auto.allowed_tools) && auto.allowed_tools.length > 0
          ? auto.allowed_tools
          : undefined,
      model: effectiveModel,
      fallback_models: effectiveFallbackModels,
      temperature: effectiveTemp,
      approval_mode: effectiveApprovalMode,
      headless: params.triggerSource === 'cron' || params.triggerSource === 'webhook',
    };

    const ports = createDefaultAgentRuntimePorts();
    const stream = streamAgentChat(chatPayload, effUserId, params.signal, ports);

    let finalAnswer = '';
    const collectedTraces: Array<{
      id?: string;
      tool?: string;
      input?: Record<string, any>;
      output?: any;
      status: 'running' | 'done';
    }> = [];
    let usageSummary: AgentUsageSummary | undefined;
    let streamError: string | null = null;

    for await (const event of stream) {
      if (event.step === 'answer' && event.delta) {
        finalAnswer += event.delta;
      } else if (event.step === 'action') {
        collectedTraces.push({
          id: event.id,
          tool: event.tool,
          input: event.input,
          status: 'running',
        });
      } else if (event.step === 'observation') {
        const matched = event.id
          ? collectedTraces.find((t) => t.id === event.id)
          : collectedTraces[collectedTraces.length - 1];
        if (matched && (event.id || matched.tool === event.tool)) {
          matched.output = event.output;
          matched.status = 'done';
        }
      } else if (event.step === 'usage' && event.usage) {
        usageSummary = event.usage;
      } else if (event.step === 'error' && event.error) {
        streamError = event.error;
      }
    }

    if (streamError && !finalAnswer) {
      throw new Error(streamError);
    }

    await AutomationRepository.incrementExecution(auto.id);

    const parsedResult = extractStructuredJson(finalAnswer);
    const decisionVal = parsedResult?.decision ? String(parsedResult.decision).toUpperCase() : null;

    const postResult = await runAutomationPostPlugins({
      plugins,
      automation: auto,
      prompt,
      body,
      sessionId,
      parsedResult,
      finalAnswer,
    });

    const isSkipped =
      parsedResult?.skipped === true ||
      String(parsedResult?.status || '').toLowerCase() === 'skipped' ||
      decisionVal === 'SKIP';
    const finalSessionTitle = isSkipped
      ? `⏭ [SKIP] [${auto.name}] ${cleanPromptPreview}`
      : decisionVal
        ? `⚡ [${auto.name}] [${decisionVal}] ${cleanPromptPreview}`
        : sessionTitle;

    await ChatSessionRepository.updateSession(sessionId, {
      title: finalSessionTitle,
      decision: decisionVal,
      automation_id: auto.id,
      automation_slug: auto.slug,
      automation_name: auto.name,
    });

    const elapsed = Date.now() - startTime;

    await AutomationRunsRepository.recordRun({
      automation_id: auto.id,
      automation_slug: auto.slug,
      user_id: effUserId,
      session_id: sessionId,
      trigger_source: params.triggerSource,
      status: isSkipped ? 'skipped' : 'success',
      prompt_preview: prompt,
      ...(decisionVal ? { decision: decisionVal } : {}),
      output_preview: finalAnswer,
      ...(usageSummary ? { usage: usageSummary } : {}),
      duration_ms: elapsed,
    });

    return {
      success: true,
      ...(isSkipped ? { skipped: true } : {}),
      automation: auto.name,
      slug: auto.slug,
      session_id: sessionId,
      session_title: finalSessionTitle,
      decision: decisionVal,
      ...(parsedResult?.outcome ? { outcome: parsedResult.outcome } : {}),
      ...(parsedResult?.exclude_reason ? { exclude_reason: parsedResult.exclude_reason } : {}),
      ...(postResult.dispatches.length > 0 ? { dispatches: postResult.dispatches } : {}),
      result: parsedResult || finalAnswer,
      raw_answer: finalAnswer,
      tools_executed: collectedTraces.map((t) => t.tool),
      traces_count: collectedTraces.length,
      ...(usageSummary ? { usage: usageSummary } : {}),
      execution_time_ms: elapsed,
    };
  } catch (err: any) {
    const elapsed = Date.now() - startTime;
    const message = err?.message || 'Automation execution failed';
    try {
      await AutomationRunsRepository.recordRun({
        automation_id: auto.id,
        automation_slug: auto.slug,
        user_id: effUserId,
        session_id: sessionId,
        trigger_source: params.triggerSource,
        status: 'error',
        prompt_preview: prompt,
        duration_ms: elapsed,
        error: message,
      });
    } catch {
      // Never mask original execution error
    }
    throw err;
  }
}
