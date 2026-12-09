import { AIMessage, type BaseMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { AgentRuntimePorts } from '../ports';

/**
 * Fetches prompt & runtime context in parallel and wraps each dynamic section
 * in explicit XML boundaries without hardcoding behavioral prompt rules.
 */
export async function buildSystemPromptSection(params: {
  systemPrompt?: string;
  customRules?: string;
  sessionMemory: string[];
  userId: string;
  attachmentContextNote: string;
  extraContext?: string;
  latestUserText: string;
  activeSkills?: string[];
  ports: Pick<AgentRuntimePorts, 'prompts' | 'memories' | 'skills'>;
}): Promise<{
  basePrompt: string;
  contextBlocks: string[];
  hasMatchedSkills: boolean;
}> {
  const { prompts, memories, skills } = params.ports;
  const [resolvedPrompt, longTermMemories, matchedSkills] = await Promise.all([
    params.systemPrompt ? Promise.resolve(params.systemPrompt) : prompts.getPrompt('system_prompt'),
    memories.listMemories(params.userId, 10).catch(() => []),
    skills.matchSkillsForQuery(params.latestUserText, params.userId, params.activeSkills),
  ]);

  const contextBlocks: string[] = [];

  if (params.customRules?.trim()) {
    contextBlocks.push(`<user_rules>\n${params.customRules.trim()}\n</user_rules>`);
  }

  if (params.sessionMemory.length > 0) {
    contextBlocks.push(
      `<session_memory>\n${params.sessionMemory.map((m) => `- ${m}`).join('\n')}\n</session_memory>`
    );
  }

  if (longTermMemories.length > 0) {
    contextBlocks.push(
      `<long_term_memory>\n${longTermMemories
        .map((m) => `- [${m.category}] ${m.content}`)
        .join('\n')}\n</long_term_memory>`
    );
  }

  if (params.attachmentContextNote) {
    contextBlocks.push(`<attachments>\n${params.attachmentContextNote}\n</attachments>`);
  }

  if (params.extraContext?.trim()) {
    contextBlocks.push(`<extra_context>\n${params.extraContext.trim()}\n</extra_context>`);
  }

  if (matchedSkills.length > 0) {
    const skillsText = matchedSkills
      .map((s) => `<skill name="${s.name}" title="${s.title}">\n${s.content}\n</skill>`)
      .join('\n\n');
    contextBlocks.push(`<active_skills>\n${skillsText}\n</active_skills>`);
  }

  return {
    basePrompt: resolvedPrompt,
    contextBlocks,
    hasMatchedSkills: matchedSkills.length > 0,
  };
}

/**
 * Converts prompt sections, conversation history, and optional vision attachments into
 * a LangChain `systemPrompt` string plus typed `BaseMessage[]`.
 */
export function assembleLangChainMessages(params: {
  basePrompt: string;
  contextBlocks: string[];
  history: Array<{ role: string; content: string }>;
  imageDataUrls: string[];
}): {
  systemPrompt: string;
  messages: BaseMessage[];
} {
  const systemSections = [params.basePrompt];
  if (params.contextBlocks.length > 0) {
    systemSections.push(params.contextBlocks.join('\n\n'));
  }

  const messages: BaseMessage[] = [];
  for (let idx = 0; idx < params.history.length; idx++) {
    const m = params.history[idx];
    const isFinalUserMsg =
      idx === params.history.length - 1 && m.role === 'user' && params.imageDataUrls.length > 0;

    if (isFinalUserMsg) {
      messages.push(
        new HumanMessage({
          content: [
            { type: 'text', text: m.content || 'Analyze the attached image(s).' },
            ...params.imageDataUrls.map((url) => ({
              type: 'image_url' as const,
              image_url: { url },
            })),
          ],
        })
      );
    } else if (m.role === 'assistant') {
      messages.push(new AIMessage(m.content));
    } else if (m.role === 'system') {
      messages.push(new SystemMessage(m.content));
    } else {
      messages.push(new HumanMessage(m.content));
    }
  }

  return {
    systemPrompt: systemSections.filter(Boolean).join('\n\n'),
    messages,
  };
}
