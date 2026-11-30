import { initialIndexesMigration } from './001_initial_indexes';
import { queryIndexesMigration } from './002_query_indexes';
import { architectureAndCanonicalUsersMigration } from './003_architecture_and_canonical_users';
import {
  listAppliedMigrations as listAppliedFromDb,
  rollbackLastMigration as rollbackLastFromDb,
  runPendingMigrations as runPendingFromDb,
} from './runner';
import type { DbMigration } from './types';

export type { DbMigration, MigrationRecord, MigrationRunResult } from './types';
export { MIGRATION_LOCK_COLLECTION, MIGRATIONS_COLLECTION } from './runner';

export const ALL_MIGRATIONS: ReadonlyArray<DbMigration> = [
  initialIndexesMigration,
  queryIndexesMigration,
  architectureAndCanonicalUsersMigration,
];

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
