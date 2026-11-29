import { type Db, MongoClient } from 'mongodb';
import { appConfig } from '../config/env';
import { runPendingMigrations } from './migrations';
import { seedInitialData } from './seed';

declare global {
  // eslint-disable-next-line no-var
  var _mongoClient: MongoClient | undefined;
  // eslint-disable-next-line no-var
  var _mongoDb: Db | undefined;
  // eslint-disable-next-line no-var
  var _mongoInitPromise: Promise<void> | undefined;
}

export function utcNowIso(): string {
  return new Date().toISOString();
}

async function ensureInitialized(db: Db): Promise<void> {
  if (!global._mongoInitPromise) {
    global._mongoInitPromise = (async () => {
      await runPendingMigrations(db);
      await seedInitialData(db);
    })().catch((err) => {
      global._mongoInitPromise = undefined;
      console.warn('Database initialization warning:', err);
    });
  }
  await global._mongoInitPromise;
}

export async function getDb(): Promise<Db> {
  if (global._mongoDb) {
    await ensureInitialized(global._mongoDb);
    return global._mongoDb;
  }

  if (!global._mongoClient) {
    global._mongoClient = new MongoClient(appConfig.db.mongoUri, {
      maxPoolSize: appConfig.db.maxPoolSize,
      minPoolSize: appConfig.db.minPoolSize,
      maxIdleTimeMS: appConfig.db.maxIdleTimeMs,
      serverSelectionTimeoutMS: appConfig.db.serverSelectionTimeoutMs,
      connectTimeoutMS: appConfig.db.connectTimeoutMs,
    });
    await global._mongoClient.connect();
  }

  global._mongoDb = global._mongoClient.db(appConfig.db.databaseName);
  await ensureInitialized(global._mongoDb);
  return global._mongoDb;
}

/**
 * Closes the shared MongoDB client cleanly during graceful shutdown.
 */
export async function closeDb(): Promise<void> {
  if (global._mongoClient) {
    const client = global._mongoClient;
    global._mongoClient = undefined;
    global._mongoDb = undefined;
    global._mongoInitPromise = undefined;
    await client.close().catch(() => {});
  }
}
