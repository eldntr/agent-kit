import crypto from 'node:crypto';
import type { Db } from 'mongodb';
import type { DbMigration, MigrationRecord, MigrationRunResult } from './types';

export const MIGRATIONS_COLLECTION = '_migrations';
export const MIGRATION_LOCK_COLLECTION = '_migration_lock';
const GLOBAL_LOCK_ID = 'global_migration_lock';
const LOCK_TTL_MS = 60_000;
const LOCK_WAIT_MS = 15_000;

async function ensureMigrationsCollection(db: Db): Promise<void> {
  await db
    .collection(MIGRATIONS_COLLECTION)
    .createIndex({ id: 1 }, { name: 'idx_migrations_id', unique: true });
}

async function acquireMigrationLock(db: Db, owner: string): Promise<void> {
  const lockCol = db.collection(MIGRATION_LOCK_COLLECTION);
  await lockCol.createIndex({ id: 1 }, { name: 'idx_migration_lock_id', unique: true });

  const deadline = Date.now() + LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    const now = new Date();
    const existingDocs = await lockCol.find({ id: GLOBAL_LOCK_ID }).toArray();
    const existing = existingDocs.find((d) => d.id === GLOBAL_LOCK_ID);

    if (existing) {
      const expTime = existing.expires_at ? new Date(String(existing.expires_at)).getTime() : 0;
      if (Number.isFinite(expTime) && expTime <= now.getTime()) {
        await lockCol.deleteOne({ id: GLOBAL_LOCK_ID, owner: existing.owner }).catch(() => {});
      } else {
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
        continue;
      }
    }

    try {
      await lockCol.insertOne({
        id: GLOBAL_LOCK_ID,
        owner,
        expires_at: new Date(now.getTime() + LOCK_TTL_MS),
        acquired_at: now.toISOString(),
      });
      return;
    } catch (err: any) {
      if (err?.code === 11000) {
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
        continue;
      }
      throw err;
    }
  }

  throw new Error('Timed out waiting to acquire MongoDB migration lock.');
}

async function releaseMigrationLock(db: Db, owner: string): Promise<void> {
  await db
    .collection(MIGRATION_LOCK_COLLECTION)
    .deleteOne({ id: GLOBAL_LOCK_ID, owner })
    .catch(() => {});
}

export async function listAppliedMigrations(db: Db): Promise<MigrationRecord[]> {
  await ensureMigrationsCollection(db);
  const docs = await db
    .collection<MigrationRecord>(MIGRATIONS_COLLECTION)
    .find({}, { projection: { _id: 0 } })
    .sort({ applied_at: 1, id: 1 })
    .toArray();
  return docs;
}

export async function runPendingMigrations(
  db: Db,
  migrations: ReadonlyArray<DbMigration>
): Promise<MigrationRunResult> {
  await ensureMigrationsCollection(db);
  const owner = crypto.randomUUID();
  await acquireMigrationLock(db, owner);

  try {
    const existing = await listAppliedMigrations(db);
    const appliedIds = new Set(existing.map((m) => m.id));

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const migration of migrations) {
      if (appliedIds.has(migration.id)) {
        skipped.push(migration.id);
        continue;
      }

      await migration.up(db);
      try {
        await db.collection<MigrationRecord>(MIGRATIONS_COLLECTION).insertOne({
          id: migration.id,
          description: migration.description,
          applied_at: new Date().toISOString(),
        });
        applied.push(migration.id);
      } catch (err: any) {
        if (err?.code === 11000) {
          skipped.push(migration.id);
          continue;
        }
        throw err;
      }
    }

    return { applied, skipped };
  } finally {
    await releaseMigrationLock(db, owner);
  }
}

export async function rollbackLastMigration(
  db: Db,
  migrations: ReadonlyArray<DbMigration>
): Promise<{ rolledBack: string | null }> {
  await ensureMigrationsCollection(db);
  const owner = crypto.randomUUID();
  await acquireMigrationLock(db, owner);

  try {
    const existing = await listAppliedMigrations(db);
    if (existing.length === 0) {
      return { rolledBack: null };
    }

    const last = existing[existing.length - 1];
    const migration = migrations.find((m) => m.id === last.id);
    if (!migration) {
      throw new Error(`Cannot roll back unknown migration '${last.id}'.`);
    }
    if (!migration.down) {
      throw new Error(`Migration '${last.id}' does not define a rollback handler.`);
    }

    await migration.down(db);
    await db.collection(MIGRATIONS_COLLECTION).deleteOne({ id: last.id });
    return { rolledBack: last.id };
  } finally {
    await releaseMigrationLock(db, owner);
  }
}
