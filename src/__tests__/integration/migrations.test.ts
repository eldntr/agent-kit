import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Db } from 'mongodb';
import {
  ALL_MIGRATIONS,
  listAppliedMigrations,
  MIGRATIONS_COLLECTION,
  rollbackLastMigration,
  runPendingMigrations,
} from '../../system/db/migrations';

interface FakeCollectionState {
  docs: Array<Record<string, any>>;
  indexes: Map<string, { key: Record<string, any>; unique: boolean }>;
}

function createInMemoryMongoDb() {
  const collections = new Map<string, FakeCollectionState>();

  function getColState(name: string): FakeCollectionState {
    let state = collections.get(name);
    if (!state) {
      state = { docs: [], indexes: new Map() };
      collections.set(name, state);
    }
    return state;
  }

  const db = {
    collection(name: string) {
      const state = getColState(name);
      return {
        async createIndex(key: Record<string, any>, opts?: { name?: string; unique?: boolean }) {
          const idxName = opts?.name || Object.keys(key).join('_');
          state.indexes.set(idxName, { key, unique: Boolean(opts?.unique) });
          return idxName;
        },
        async dropIndex(idxName: string) {
          if (!state.indexes.has(idxName)) {
            throw new Error(`IndexNotFound: ${idxName}`);
          }
          state.indexes.delete(idxName);
        },
        async insertOne(doc: Record<string, any>) {
          state.docs.push({ ...doc });
          return { acknowledged: true };
        },
        async deleteOne(filter: Record<string, any>) {
          const idx = state.docs.findIndex((d) =>
            Object.entries(filter).every(([k, v]) => d[k] === v)
          );
          if (idx === -1) return { deletedCount: 0 };
          state.docs.splice(idx, 1);
          return { deletedCount: 1 };
        },
        find() {
          const rows = [...state.docs];
          return {
            sort() {
              return this;
            },
            async toArray() {
              return rows.map((r) => ({ ...r }));
            },
          };
        },
      };
    },
  };

  return {
    db: db as unknown as Db,
    collections,
  };
}

describe('MongoDB versioned migrations runner', () => {
  it('applies 001_initial_indexes across collections, stays idempotent, and rolls back cleanly', async () => {
    const { db, collections } = createInMemoryMongoDb();

    // First run applies 001_initial_indexes
    const firstRun = await runPendingMigrations(db, ALL_MIGRATIONS);
    assert.deepEqual(firstRun.applied, ['001_initial_indexes']);
    assert.deepEqual(firstRun.skipped, []);

    // Verify _migrations record + indexes on all 13 collections
    const appliedList = await listAppliedMigrations(db);
    assert.equal(appliedList.length, 1);
    assert.equal(appliedList[0].id, '001_initial_indexes');

    assert.ok(collections.get(MIGRATIONS_COLLECTION)?.indexes.has('idx_migrations_id'));
    assert.ok(collections.get('users')?.indexes.has('idx_users_username'));
    assert.ok(collections.get('api_keys')?.indexes.has('idx_api_keys_hash'));
    assert.ok(collections.get('sessions')?.indexes.has('idx_sessions_id'));
    assert.ok(collections.get('messages')?.indexes.has('idx_messages_session_created'));
    assert.ok(collections.get('session_files')?.indexes.has('idx_session_files_unique'));
    assert.ok(collections.get('user_memories')?.indexes.has('idx_user_memories_user'));
    assert.ok(collections.get('automations')?.indexes.has('idx_automations_id'));
    assert.ok(collections.get('automation_runs')?.indexes.has('idx_automation_runs_auto_created'));
    assert.ok(collections.get('models')?.indexes.has('idx_models_user_model'));
    assert.ok(collections.get('skills')?.indexes.has('idx_skills_user_name'));
    assert.ok(collections.get('mcp_servers')?.indexes.has('idx_mcp_servers_user_name'));
    assert.ok(collections.get('services')?.indexes.has('idx_services_name'));
    assert.ok(collections.get('prompts')?.indexes.has('idx_prompts_name'));

    // Second run is idempotent (skips already-applied migration)
    const secondRun = await runPendingMigrations(db, ALL_MIGRATIONS);
    assert.deepEqual(secondRun.applied, []);
    assert.deepEqual(secondRun.skipped, ['001_initial_indexes']);

    // Rollback drops created indexes and removes _migrations record
    const rollback = await rollbackLastMigration(db, ALL_MIGRATIONS);
    assert.equal(rollback.rolledBack, '001_initial_indexes');
    assert.equal((await listAppliedMigrations(db)).length, 0);
    assert.equal(collections.get('users')?.indexes.has('idx_users_username'), false);
    assert.equal(collections.get('automations')?.indexes.has('idx_automations_id'), false);

    // Rolling back when empty returns null safely
    const emptyRollback = await rollbackLastMigration(db, ALL_MIGRATIONS);
    assert.equal(emptyRollback.rolledBack, null);
  });
});
