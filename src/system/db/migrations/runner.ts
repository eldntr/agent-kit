import type { Db } from 'mongodb';
import type { DbMigration, MigrationRecord, MigrationRunResult } from './types';

export const MIGRATIONS_COLLECTION = '_migrations';

async function ensureMigrationsCollection(db: Db): Promise<void> {
  await db
    .collection(MIGRATIONS_COLLECTION)
    .createIndex({ id: 1 }, { name: 'idx_migrations_id', unique: true });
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
    await db.collection<MigrationRecord>(MIGRATIONS_COLLECTION).insertOne({
      id: migration.id,
      description: migration.description,
      applied_at: new Date().toISOString(),
    });
    applied.push(migration.id);
  }

  return { applied, skipped };
}

export async function rollbackLastMigration(
  db: Db,
  migrations: ReadonlyArray<DbMigration>
): Promise<{ rolledBack: string | null }> {
  await ensureMigrationsCollection(db);

  const existing = await listAppliedMigrations(db);
  if (existing.length === 0) {
    return { rolledBack: null };
  }

  const last = existing[existing.length - 1];
  const migration = migrations.find((m) => m.id === last.id);
  if (migration?.down) {
    await migration.down(db);
  }

  await db.collection(MIGRATIONS_COLLECTION).deleteOne({ id: last.id });
  return { rolledBack: last.id };
}
