import { MongoClient } from 'mongodb';
import { appConfig } from '../../config/env';
import { listAppliedMigrations, rollbackLastMigration, runPendingMigrations } from './index';

async function main(): Promise<void> {
  const command = (process.argv[2] || 'up').trim().toLowerCase();
  const client = new MongoClient(appConfig.db.mongoUri, {
    serverSelectionTimeoutMS: appConfig.db.serverSelectionTimeoutMs,
    connectTimeoutMS: appConfig.db.connectTimeoutMs,
  });

  await client.connect();
  try {
    const db = client.db(appConfig.db.databaseName);

    if (command === 'status') {
      const applied = await listAppliedMigrations(db);
      console.log(`Applied migrations (${applied.length}):`);
      for (const m of applied) {
        console.log(`- ${m.id} (${m.applied_at}): ${m.description}`);
      }
      return;
    }

    if (command === 'down') {
      const res = await rollbackLastMigration(db);
      console.log(
        res.rolledBack
          ? `Rolled back migration: ${res.rolledBack}`
          : 'No applied migrations to roll back.'
      );
      return;
    }

    const res = await runPendingMigrations(db);
    console.log(
      `Migrations complete. Applied: [${res.applied.join(', ')}], Skipped: [${res.skipped.join(', ')}]`
    );
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('Migration CLI failed:', err);
  process.exit(1);
});
