import type { Db, IndexSpecification } from 'mongodb';
import type { DbMigration } from './types';

interface IndexSpecEntry {
  collection: string;
  key: IndexSpecification;
  name: string;
  unique?: boolean;
}

const INITIAL_INDEXES: ReadonlyArray<IndexSpecEntry> = [
  // Auth & API keys
  { collection: 'users', key: { username: 1 }, name: 'idx_users_username', unique: true },
  { collection: 'users', key: { id: 1 }, name: 'idx_users_id', unique: true },
  { collection: 'api_keys', key: { key_hash: 1 }, name: 'idx_api_keys_hash', unique: true },
  {
    collection: 'api_keys',
    key: { user_id: 1, created_at: -1 },
    name: 'idx_api_keys_user_created',
  },

  // Chat sessions, messages, files, memories
  { collection: 'sessions', key: { id: 1 }, name: 'idx_sessions_id', unique: true },
  {
    collection: 'sessions',
    key: { user_id: 1, updated_at: -1 },
    name: 'idx_sessions_user_updated',
  },
  {
    collection: 'messages',
    key: { session_id: 1, created_at: 1 },
    name: 'idx_messages_session_created',
  },
  {
    collection: 'session_files',
    key: { session_id: 1, user_id: 1, filename: 1 },
    name: 'idx_session_files_unique',
    unique: true,
  },
  {
    collection: 'user_memories',
    key: { user_id: 1, updated_at: -1 },
    name: 'idx_user_memories_user',
  },

  // Automations & audit runs
  { collection: 'automations', key: { id: 1 }, name: 'idx_automations_id', unique: true },
  { collection: 'automations', key: { user_id: 1, slug: 1 }, name: 'idx_automations_user_slug' },
  {
    collection: 'automations',
    key: { is_active: 1, schedule_cron: 1 },
    name: 'idx_automations_cron_active',
  },
  {
    collection: 'automation_runs',
    key: { automation_id: 1, created_at: -1 },
    name: 'idx_automation_runs_auto_created',
  },

  // Catalog collections
  { collection: 'models', key: { user_id: 1, model_id: 1 }, name: 'idx_models_user_model' },
  { collection: 'skills', key: { user_id: 1, name: 1 }, name: 'idx_skills_user_name' },
  { collection: 'mcp_servers', key: { user_id: 1, name: 1 }, name: 'idx_mcp_servers_user_name' },
  { collection: 'services', key: { name: 1 }, name: 'idx_services_name' },
  { collection: 'prompts', key: { name: 1 }, name: 'idx_prompts_name' },
];

export const initialIndexesMigration: DbMigration = {
  id: '001_initial_indexes',
  description: 'Create core unique and query indexes across all application collections',

  async up(db: Db): Promise<void> {
    for (const spec of INITIAL_INDEXES) {
      await db.collection(spec.collection).createIndex(spec.key, {
        name: spec.name,
        ...(spec.unique ? { unique: true } : {}),
      });
    }
  },

  async down(db: Db): Promise<void> {
    for (const spec of INITIAL_INDEXES) {
      try {
        await db.collection(spec.collection).dropIndex(spec.name);
      } catch {
        // Ignore missing index during rollback
      }
    }
  },
};
