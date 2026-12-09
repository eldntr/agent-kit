import { type Db, MongoClient } from 'mongodb';
import { appConfig } from '../config/env';
import { logger } from '../logger';
import { runPendingMigrations } from './migrations';
import { seedInitialData } from './seed';

declare global {
  // eslint-disable-next-line no-var
  var _mongoClient: MongoClient | undefined;
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
  // eslint-disable-next-line no-var
  var _mongoDb: Db | undefined;
  // eslint-disable-next-line no-var
  var _mongoInitPromise: Promise<void> | undefined;
}

export function utcNowIso(): string {
  return new Date().toISOString();
}

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build'
  );
}

async function ensureInitialized(db: Db): Promise<void> {
  if (!global._mongoInitPromise) {
    global._mongoInitPromise = (async () => {
      if (process.env.SKIP_AUTO_MIGRATE !== 'true') {
        await runPendingMigrations(db);
      }
      await seedInitialData(db);
    })().catch((err) => {
      global._mongoInitPromise = undefined;
      if (isProductionRuntime()) {
        throw err;
      }
      logger.warn('Database initialization warning', { err });
    });
  }
  await global._mongoInitPromise;
}

async function getConnectedClient(): Promise<MongoClient> {
  if (global._mongoClient) {
    return global._mongoClient;
  }

  if (!global._mongoClientPromise) {
    const client = new MongoClient(appConfig.db.mongoUri, {
      maxPoolSize: appConfig.db.maxPoolSize,
      minPoolSize: appConfig.db.minPoolSize,
      maxIdleTimeMS: appConfig.db.maxIdleTimeMs,
      serverSelectionTimeoutMS: appConfig.db.serverSelectionTimeoutMs,
      connectTimeoutMS: appConfig.db.connectTimeoutMs,
    });
    global._mongoClientPromise = client
      .connect()
      .then((connected) => {
        global._mongoClient = connected;
        return connected;
      })
      .catch((err) => {
        global._mongoClientPromise = undefined;
        throw err;
      });
  }

  return global._mongoClientPromise;
}

export async function getMongoClient(): Promise<MongoClient> {
  return getConnectedClient();
}

export async function getDb(): Promise<Db> {
  if (!global._mongoDb) {
    const client = await getConnectedClient();
    global._mongoDb = client.db(appConfig.db.databaseName);
  }
  await ensureInitialized(global._mongoDb);
  return global._mongoDb;
}

/**
 * Closes the shared MongoDB client cleanly during graceful shutdown.
 */
export async function closeDb(): Promise<void> {
  const client = global._mongoClient;
  global._mongoClient = undefined;
  global._mongoClientPromise = undefined;
  global._mongoDb = undefined;
  global._mongoInitPromise = undefined;
  if (client) {
    await client.close().catch(() => {});
  }
}
