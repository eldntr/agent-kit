import type OpenAI from 'openai';
import { resolveAgentRuntimePorts, type AgentRuntimePorts } from '../ports';

export async function buildSystemPromptSection(params: {
  systemPrompt?: string;
  customRules?: string;
  sessionMemory: string[];
  userId: string;
  attachmentContextNote: string;
  extraContext?: string;
  latestUserText: string;
  activeSkills?: string[];
  ports?: Partial<AgentRuntimePorts>;
}): Promise<{
  basePrompt: string;
  contextBlocks: string[];
  hasMatchedSkills: boolean;
}> {
  const { prompts, memories, skills } = resolveAgentRuntimePorts(params.ports);
  const [resolvedPrompt, longTermMemories, matchedSkills] = await Promise.all([
    params.systemPrompt ? Promise.resolve(params.systemPrompt) : prompts.getPrompt('system_prompt'),
    memories.listMemories(params.userId, 10).catch(() => []),
    skills.matchSkillsForQuery(params.latestUserText, params.userId, params.activeSkills),
  ]);

  let basePrompt = resolvedPrompt;
  if (params.customRules?.trim()) {
    basePrompt = `${basePrompt}\n\n## ADDITIONAL USER INSTRUCTIONS / RULES:\n${params.customRules.trim()}`;
  }

  const contextBlocks: string[] = [];
  if (params.sessionMemory.length > 0) {
    contextBlocks.push(
      `[SESSION WORKING MEMORY (Current Chat Only)]\n${params.sessionMemory
        .map((m) => `- ${m}`)
        .join('\n')}`
    );
  }

  if (longTermMemories.length > 0) {
    contextBlocks.push(
      `[LONG-TERM USER MEMORY (Cross-Session Preferences & Facts)]\n${longTermMemories
        .map((m) => `- [${m.category}] ${m.content}`)
        .join('\n')}`
    );
  }

  if (params.attachmentContextNote) {
    contextBlocks.push(params.attachmentContextNote);
  }
  if (params.extraContext?.trim()) {
    contextBlocks.push(`[ADDITIONAL CONTEXT]\n${params.extraContext.trim()}`);
  }

  if (matchedSkills.length > 0) {
    const skillsText = matchedSkills
      .map((s) => `[ACTIVE SKILL SOP: ${s.name} — ${s.title}]\n${s.content}`)
      .join('\n\n');
    contextBlocks.push(skillsText);
    contextBlocks.push(
      `[INTERLEAVED REASONING & RESPONSE PROTOCOL]\n` +
        `- Put internal planning, step selection, and reasoning about tool selection inside <think>...</think> tags.\n` +
        `- Put user-facing Response OUTSIDE <think> tags.\n` +
        `- Go straight to <think>brief plan</think> and call manage_todos or the needed tool.`
    );
  }

  return {
    basePrompt,
    contextBlocks,
    hasMatchedSkills: matchedSkills.length > 0,
  };
}

export function assembleOpenAIMessages(params: {
  basePrompt: string;
  contextBlocks: string[];
  history: Array<{ role: string; content: string }>;
  imageDataUrls: string[];
}): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: params.basePrompt },
  ];
  if (params.contextBlocks.length > 0) {
    llmMessages.push({
      role: 'system',
      content: params.contextBlocks.join('\n\n'),
    });
  }

  for (let idx = 0; idx < params.history.length; idx++) {
    const m = params.history[idx];
    const isFinalUserMsg =
      idx === params.history.length - 1 && m.role === 'user' && params.imageDataUrls.length > 0;

    if (isFinalUserMsg) {
      const parts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
        { type: 'text', text: m.content || 'Analyze the attached image(s).' },
        ...params.imageDataUrls.map((url) => ({
          type: 'image_url' as const,
          image_url: { url },
        })),
      ];
      llmMessages.push({ role: 'user', content: parts });
    } else if (m.role === 'assistant') {
      llmMessages.push({ role: 'assistant', content: m.content });
    } else if (m.role === 'system') {
      llmMessages.push({ role: 'system', content: m.content });
    } else {
      llmMessages.push({ role: 'user', content: m.content });
    }
  }

  return llmMessages;
}

export function buildStageReminder(
  currentDomain: string,
  toolOutput: unknown,
  compactedOutput: unknown
): string {
  if (currentDomain === 'plan') {
    return '\n\n[STAGE COMPLETED: Wrap a concise 1-sentence reasoning in <think>...</think> explaining your next action, then invoke the next single-domain tool or provide your response.]';
  }
  if (currentDomain === 'sandbox' || currentDomain === 'python') {
    const rawStr = typeof toolOutput === 'string' ? toolOutput : '';
    const chartMatches = Array.from(
      rawStr.matchAll(
        /(?:\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/[a-zA-Z0-9_\-.]+\.png(?:\?[^\s)"'`\]]+)?|\/charts\/(?:[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_\-.]+\.png)/gi
      )
    ).map((m) => m[0]);

    if (chartMatches.length > 0) {
      const chartTags = [...new Set(chartMatches)]
        .map((u) => `![Analysis Chart](${u})`)
        .join('\n\n');
      return `\n\n[STAGE COMPLETED: A chart was successfully generated!\nIn your response narrative, embed the chart inline using:\n${chartTags}\nPlace this image tag naturally where you discuss the visual findings.]`;
    }
    return '\n\n[STAGE COMPLETED: Summarize the sandbox computation and findings in clear, complete sentences.]';
  }
  if (currentDomain === 'search') {
    return '\n\n[STAGE COMPLETED: Synthesize the retrieved information into a concise, accurate response.]';
  }

  const hasError =
    typeof compactedOutput === 'string' &&
    (compactedOutput.includes('"error"') || compactedOutput.includes('Failed to'));
  const errorGuidance = hasError
    ? ' NOTE: If a tool returned an error, do not repeat the exact failing call unchanged; explain or use an alternative source/stage.'
    : '';
  return `\n\n[STAGE COMPLETED: First write 2-3 clear sentences digesting the exact numbers/facts from the output above.${errorGuidance} Then use <think>...</think> to choose your next step (or analyze exported files in sandbox via data/<filename>).]`;
}
