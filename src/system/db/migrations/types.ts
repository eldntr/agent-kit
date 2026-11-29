import type { Db } from 'mongodb';

export interface DbMigration {
  readonly id: string;
  readonly description: string;
  up(db: Db): Promise<void>;
  down?(db: Db): Promise<void>;
}

export interface MigrationRecord {
  id: string;
  description: string;
  applied_at: string;
}

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
}
