import type { Db, IndexSpecification } from 'mongodb';
import type { DbMigration } from './types';

interface QueryIndexEntry {
  collection: string;
  key: IndexSpecification;
  name: string;
  unique?: boolean;
  expireAfterSeconds?: number;
}

const QUERY_AND_TTL_INDEXES: ReadonlyArray<QueryIndexEntry> = [
  { collection: 'automations', key: { slug: 1 }, name: 'idx_automations_slug' },
  {
    collection: 'automations',
    key: { user_id: 1, created_at: -1 },
    name: 'idx_automations_user_created',
  },
  {
    collection: 'automation_runs',
    key: { user_id: 1, automation_id: 1, created_at: -1 },
    name: 'idx_automation_runs_user_auto_created',
  },
  {
    collection: 'automation_runs',
    key: { user_id: 1, automation_slug: 1, created_at: -1 },
    name: 'idx_automation_runs_user_slug_created',
  },
  {
    collection: 'session_files',
    key: { session_id: 1, user_id: 1, updated_at: -1 },
    name: 'idx_session_files_session_user_updated',
  },
  { collection: 'revoked_tokens', key: { jti: 1 }, name: 'idx_revoked_tokens_jti', unique: true },
  {
    collection: 'revoked_tokens',
    key: { expires_at: 1 },
    name: 'idx_revoked_tokens_ttl',
    expireAfterSeconds: 0,
  },
  {
    collection: '_scheduler_locks',
    key: { key: 1 },
    name: 'idx_scheduler_locks_key',
    unique: true,
  },
  {
    collection: '_scheduler_locks',
    key: { expires_at: 1 },
    name: 'idx_scheduler_locks_ttl',
    expireAfterSeconds: 0,
  },
  {
    collection: '_migration_lock',
    key: { expires_at: 1 },
    name: 'idx_migration_lock_ttl',
    expireAfterSeconds: 0,
  },
];

export const queryIndexesMigration: DbMigration = {
  id: '002_query_indexes',
  description:
    'Add query-covering indexes, TTL cleanup indexes, and backfill missing user_id fields',

  async up(db: Db): Promise<void> {
    for (const spec of QUERY_AND_TTL_INDEXES) {
      await db.collection(spec.collection).createIndex(spec.key, {
        name: spec.name,
        ...(spec.unique ? { unique: true } : {}),
        ...(spec.expireAfterSeconds !== undefined
          ? { expireAfterSeconds: spec.expireAfterSeconds }
          : {}),
      });
    }

    // Backfill legacy documents missing user_id so indexed equality queries remain accurate
    for (const colName of ['sessions', 'session_files']) {
      const col = db.collection(colName) as {
        updateMany?: (filter: Record<string, any>, update: Record<string, any>) => Promise<unknown>;
      };
      if (typeof col.updateMany === 'function') {
        await col.updateMany(
          { $or: [{ user_id: { $exists: false } }, { user_id: null }, { user_id: '' }] },
          { $set: { user_id: 'default' } }
        );
      }
    }
  },

  async down(db: Db): Promise<void> {
    for (const spec of QUERY_AND_TTL_INDEXES) {
      try {
        await db.collection(spec.collection).dropIndex(spec.name);
      } catch {
        // Ignore missing index during rollback
      }
    }
  },
};
