import { MongoClient, type Db } from 'mongodb';
import { appConfig } from '../config/env';
import { seedInitialData } from './seed';

declare global {
  // eslint-disable-next-line no-var
  var _mongoClient: MongoClient | undefined;
  // eslint-disable-next-line no-var
  var _mongoDb: Db | undefined;
  // eslint-disable-next-line no-var
  var _mongoSeedPromise: Promise<void> | undefined;
}

export function utcNowIso(): string {
  return new Date().toISOString();
}

async function ensureSeeded(db: Db): Promise<void> {
  if (!global._mongoSeedPromise) {
    global._mongoSeedPromise = seedInitialData(db).catch((err) => {
      global._mongoSeedPromise = undefined;
      console.warn('Seed warning:', err);
    });
  }
  await global._mongoSeedPromise;
}

export async function getDb(): Promise<Db> {
  if (global._mongoDb) {
    await ensureSeeded(global._mongoDb);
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
  await ensureSeeded(global._mongoDb);
  return global._mongoDb;
}
