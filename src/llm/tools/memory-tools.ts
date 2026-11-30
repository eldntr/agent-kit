import { ChatSessionRepository, UserMemoryRepository } from '../../system/db/chat-repo';
import type { AgentToolDefinition, ToolContext } from './types';

export function buildMemoryTools(ctx: ToolContext): AgentToolDefinition[] {
  const { sessionId: sid, userId: uid } = ctx;

  return [
    {
      name: 'remember_in_session',
      domain: 'memory',
      requiresApproval: false,
      description:
        'Saves an important fact, user preference, or key finding into the CURRENT chat session working memory (never leaked to other sessions).',
      parameters: {
        type: 'object',
        properties: {
          fact: {
            type: 'string',
            description: 'Concise statement to remember in this session.',
          },
        },
        required: ['fact'],
      },
      execute: async ({ fact }) => {
        const clean = String(fact || '').trim();
        if (!clean) {
          return JSON.stringify({ status: 'ignored', reason: 'Empty fact' });
        }
        if (sid === 'ephemeral') {
          return JSON.stringify({
            type: 'session_memory',
            action: 'remembered',
            fact: clean,
            memory: [clean],
          });
        }
        const updated = await ChatSessionRepository.addMemoryItem(sid, clean);
        return JSON.stringify({
          type: 'session_memory',
          action: 'remembered',
          fact: clean,
          memory: updated,
        });
      },
    },
    {
      name: 'forget_in_session',
      domain: 'memory',
      requiresApproval: false,
      description:
        'Removes a note from the current chat session working memory matching a keyword.',
      parameters: {
        type: 'object',
        properties: {
          keyword: {
            type: 'string',
            description: 'Keyword to remove from current session memory.',
          },
        },
        required: ['keyword'],
      },
      execute: async ({ keyword }) => {
        if (sid === 'ephemeral') {
          return JSON.stringify({
            type: 'session_memory',
            action: 'forgotten',
            memory: [],
          });
        }
        const updated = await ChatSessionRepository.removeMemoryItem(sid, String(keyword || ''));
        return JSON.stringify({
          type: 'session_memory',
          action: 'forgotten',
          keyword,
          memory: updated,
        });
      },
    },
    {
      name: 'save_user_memory',
      domain: 'memory',
      requiresApproval: false,
      description:
        'Saves a persistent long-term memory or standing preference for the current user across all future sessions.',
      parameters: {
        type: 'object',
        properties: {
          content: {
            type: 'string',
            description: 'Persistent fact or user preference to save.',
          },
          category: {
            type: 'string',
            description: 'Optional category (preference, workflow, risk, general).',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional short keyword tags.',
          },
        },
        required: ['content'],
      },
      execute: async ({ content, category, tags }) => {
        const clean = String(content || '').trim();
        if (!clean) {
          return JSON.stringify({ error: 'Memory content cannot be empty.' });
        }
        const record = await UserMemoryRepository.saveMemory({
          userId: uid,
          content: clean,
          category: typeof category === 'string' ? category : undefined,
          tags: Array.isArray(tags) ? tags.map(String) : undefined,
        });
        return JSON.stringify({
          type: 'user_memory_saved',
          memory: record,
        });
      },
    },
    {
      name: 'search_user_memory',
      domain: 'memory',
      requiresApproval: false,
      description:
        'Searches persistent cross-session long-term memories owned by the current account.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Keywords or topic to search.',
          },
        },
        required: ['query'],
      },
      execute: async ({ query }) => {
        const hits = await UserMemoryRepository.searchMemories(uid, String(query || ''), 10);
        return JSON.stringify({
          query: String(query || ''),
          count: hits.length,
          memories: hits,
        });
      },
    },
    {
      name: 'delete_user_memory',
      domain: 'memory',
      requiresApproval: false,
      description: 'Deletes persistent long-term user memory entries by ID or keyword.',
      parameters: {
        type: 'object',
        properties: {
          id_or_keyword: {
            type: 'string',
            description: 'Memory ID or matching keyword to delete.',
          },
        },
        required: ['id_or_keyword'],
      },
      execute: async ({ id_or_keyword }) => {
        const deleted = await UserMemoryRepository.deleteMemory(String(id_or_keyword || ''), uid);
        return JSON.stringify({
          deleted_count: deleted,
        });
      },
    },
  ];
}
