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
        async updateMany(filter: Record<string, any>, update: Record<string, any>) {
          let modifiedCount = 0;
          for (const d of state.docs) {
            const matchesUser = !filter.user_id || d.user_id === filter.user_id;
            const missingOwner = filter.$or
              ? d.owner_id === undefined || d.owner_id === null || d.owner_id === ''
              : true;
            const hasOwner = filter.owner_id?.$exists ? d.owner_id !== undefined : true;
            if (matchesUser && missingOwner && hasOwner) {
              if (update.$set) {
                Object.assign(d, update.$set);
                modifiedCount += 1;
              }
              if (update.$unset && 'owner_id' in update.$unset) {
                delete d.owner_id;
                modifiedCount += 1;
              }
            }
          }
          return { modifiedCount };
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
  it('applies 001, 002 & 003 migrations across collections, stays idempotent, and rolls back cleanly', async () => {
    const { db, collections } = createInMemoryMongoDb();

    // First run applies 001_initial_indexes, 002_query_indexes, and 003_architecture_and_canonical_users
    const firstRun = await runPendingMigrations(db, ALL_MIGRATIONS);
    assert.deepEqual(firstRun.applied, [
      '001_initial_indexes',
      '002_query_indexes',
      '003_architecture_and_canonical_users',
    ]);
    assert.deepEqual(firstRun.skipped, []);

    const appliedList = await listAppliedMigrations(db);
    assert.equal(appliedList.length, 3);
    assert.equal(appliedList[0].id, '001_initial_indexes');
    assert.equal(appliedList[1].id, '002_query_indexes');
    assert.equal(appliedList[2].id, '003_architecture_and_canonical_users');

    assert.ok(collections.get(MIGRATIONS_COLLECTION)?.indexes.has('idx_migrations_id'));
    assert.ok(collections.get('users')?.indexes.has('idx_users_username'));
    assert.ok(collections.get('api_keys')?.indexes.has('idx_api_keys_hash'));
    assert.ok(collections.get('sessions')?.indexes.has('idx_sessions_id'));
    assert.ok(collections.get('messages')?.indexes.has('idx_messages_session_created'));
    assert.ok(collections.get('session_files')?.indexes.has('idx_session_files_unique'));
    assert.ok(
      collections.get('session_files')?.indexes.has('idx_session_files_session_user_updated')
    );
    assert.ok(collections.get('user_memories')?.indexes.has('idx_user_memories_user'));
    assert.ok(collections.get('automations')?.indexes.has('idx_automations_id'));
    assert.ok(collections.get('automations')?.indexes.has('idx_automations_slug'));
    assert.ok(
      collections.get('automation_runs')?.indexes.has('idx_automation_runs_user_auto_created')
    );
    assert.ok(collections.get('revoked_tokens')?.indexes.has('idx_revoked_tokens_ttl'));
    assert.ok(collections.get('_scheduler_locks')?.indexes.has('idx_scheduler_locks_ttl'));

    // Second run is idempotent
    const secondRun = await runPendingMigrations(db, ALL_MIGRATIONS);
    assert.deepEqual(secondRun.applied, []);
    assert.deepEqual(secondRun.skipped, [
      '001_initial_indexes',
      '002_query_indexes',
      '003_architecture_and_canonical_users',
    ]);

    // Rollback 003, then 002, then 001
    const rollback3 = await rollbackLastMigration(db, ALL_MIGRATIONS);
    assert.equal(rollback3.rolledBack, '003_architecture_and_canonical_users');
    assert.equal(
      collections.get('user_memories')?.indexes.has('idx_user_memories_content_text'),
      false
    );

    const rollback2 = await rollbackLastMigration(db, ALL_MIGRATIONS);
    assert.equal(rollback2.rolledBack, '002_query_indexes');
    assert.equal(collections.get('automations')?.indexes.has('idx_automations_slug'), false);

    const rollback1 = await rollbackLastMigration(db, ALL_MIGRATIONS);
    assert.equal(rollback1.rolledBack, '001_initial_indexes');
    assert.equal((await listAppliedMigrations(db)).length, 0);
    assert.equal(collections.get('users')?.indexes.has('idx_users_username'), false);

    // Rolling back when empty returns null safely
    const emptyRollback = await rollbackLastMigration(db, ALL_MIGRATIONS);
    assert.equal(emptyRollback.rolledBack, null);
  });
});
