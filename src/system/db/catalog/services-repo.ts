import crypto from 'node:crypto';
import { getDb } from '../connection';
import { loadServiceSeeds, type NormalizedServiceSeed } from '../seed-loader';

export interface ServiceRecord {
  id: string;
  name: string;
  label: string;
  url: string;
  timeout_ms: number;
  default_limit?: number;
  description: string;
  is_system: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const SERVICE_CACHE_TTL_MS = 60_000;

let cachedServices: Map<string, ServiceRecord> | null = null;
let cacheTimestamp = 0;

function normalizeServiceRecord(doc: Record<string, unknown>): ServiceRecord {
  const { _id, ...rest } = doc;
  const name = String(rest.name || '')
    .trim()
    .toLowerCase();
  const url = String(rest.url || '')
    .trim()
    .replace(/\/+$/, '');
  const timeoutMs =
    typeof rest.timeout_ms === 'number' &&
    Number.isFinite(rest.timeout_ms) &&
    rest.timeout_ms >= 500
      ? Math.trunc(rest.timeout_ms)
      : 5000;
  const defaultLimit =
    typeof rest.default_limit === 'number' &&
    Number.isFinite(rest.default_limit) &&
    rest.default_limit >= 1
      ? Math.trunc(rest.default_limit)
      : undefined;

  return {
    id: String(rest.id || _id || ''),
    name,
    label: String(rest.label || name),
    url,
    timeout_ms: timeoutMs,
    ...(defaultLimit !== undefined ? { default_limit: defaultLimit } : {}),
    description: typeof rest.description === 'string' ? rest.description : '',
    is_system: rest.is_system !== false,
    is_active: rest.is_active !== false,
    created_at: String(rest.created_at || ''),
    updated_at: String(rest.updated_at || ''),
  };
}

function seedToRecord(seed: NormalizedServiceSeed): ServiceRecord {
  return {
    id: seed.id || crypto.randomUUID(),
    name: seed.name,
    label: seed.label,
    url: seed.url,
    timeout_ms: seed.timeout_ms,
    ...(seed.default_limit !== undefined ? { default_limit: seed.default_limit } : {}),
    description: seed.description,
    is_system: seed.is_system,
    is_active: seed.is_active,
    created_at: '',
    updated_at: '',
  };
}

function loadFallbackServicesMap(): Map<string, ServiceRecord> {
  const map = new Map<string, ServiceRecord>();
  for (const seed of loadServiceSeeds()) {
    if (!seed.is_active) continue;
    map.set(seed.name, seedToRecord(seed));
  }
  return map;
}

/**
 * Reads external REST service endpoints from MongoDB (`services` collection)
 * with a 60-second in-memory TTL cache and seed-manifest fallback.
 */
export class ServicesRepository {
  static clearCache(): void {
    cachedServices = null;
    cacheTimestamp = 0;
  }

  static async listServices(): Promise<ServiceRecord[]> {
    const now = Date.now();
    if (cachedServices && now - cacheTimestamp < SERVICE_CACHE_TTL_MS) {
      return [...cachedServices.values()];
    }

    try {
      const db = await getDb();
      const col = db.collection('services');
      const docs = await col
        .find({ is_active: { $ne: false } })
        .sort({ name: 1 })
        .toArray();

      if (docs.length === 0) {
        const totalDocs = await col.countDocuments({}, { limit: 1 });
        if (totalDocs === 0) {
          return [...loadFallbackServicesMap().values()];
        }
      }

      const nextMap = new Map<string, ServiceRecord>();
      for (const doc of docs) {
        const record = normalizeServiceRecord(doc as Record<string, unknown>);
        if (record.name && record.url) {
          nextMap.set(record.name, record);
        }
      }

      cachedServices = nextMap;
      cacheTimestamp = now;
      return [...nextMap.values()];
    } catch {
      return [...loadFallbackServicesMap().values()];
    }
  }

  static async getService(name: string): Promise<ServiceRecord | null> {
    const key = name.trim().toLowerCase();
    if (!key) return null;

    const now = Date.now();
    if (cachedServices && now - cacheTimestamp < SERVICE_CACHE_TTL_MS) {
      return cachedServices.get(key) ?? null;
    }

    const services = await ServicesRepository.listServices();
    return services.find((svc) => svc.name === key) ?? null;
  }
}
