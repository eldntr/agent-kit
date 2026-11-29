import { initialIndexesMigration } from './001_initial_indexes';
import {
  listAppliedMigrations as listAppliedFromDb,
  rollbackLastMigration as rollbackLastFromDb,
  runPendingMigrations as runPendingFromDb,
} from './runner';
import type { DbMigration } from './types';

export type { DbMigration, MigrationRecord, MigrationRunResult } from './types';
export { MIGRATIONS_COLLECTION } from './runner';

export const ALL_MIGRATIONS: ReadonlyArray<DbMigration> = [initialIndexesMigration];

export async function runPendingMigrations(
  db: Parameters<typeof runPendingFromDb>[0],
  migrations: ReadonlyArray<DbMigration> = ALL_MIGRATIONS
) {
  return runPendingFromDb(db, migrations);
}

export async function rollbackLastMigration(
  db: Parameters<typeof rollbackLastFromDb>[0],
  migrations: ReadonlyArray<DbMigration> = ALL_MIGRATIONS
) {
  return rollbackLastFromDb(db, migrations);
}

export async function listAppliedMigrations(db: Parameters<typeof listAppliedFromDb>[0]) {
  return listAppliedFromDb(db);
}
