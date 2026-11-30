import crypto from 'node:crypto';
import { appConfig } from '../../config/env';
import { decryptRecord, encryptRecord, maskHeaders } from '../../security/crypto';
import { getDb, utcNowIso } from '../connection';

function getMcpEncryptionSecret(): string {
  return appConfig.security.encryptionKey || appConfig.auth.sessionSecret;
}

export class MCPServerRepository {
  static async listServers(
    userId?: string,
    options?: { includeDecryptedHeaders?: boolean }
  ): Promise<any[]> {
    const db = await getDb();
    const query = userId
      ? {
          $or: [
            { is_system: true },
            { is_public: true },
            { user_id: userId },
            { user_id: { $exists: false } },
          ],
        }
      : {};
    const docs = await db.collection('mcp_servers').find(query).sort({ created_at: -1 }).toArray();
    const secret = getMcpEncryptionSecret();
    return docs.map(({ _id, headers, ...rest }) => {
      let resolvedHeaders: Record<string, string>;
      if (options?.includeDecryptedHeaders) {
        try {
          resolvedHeaders = decryptRecord(headers, secret);
        } catch {
          resolvedHeaders = {};
        }
      } else {
        resolvedHeaders = maskHeaders(headers as Record<string, string> | string | undefined);
      }

      return {
        ...rest,
        id: rest.id || String(_id),
        headers: resolvedHeaders,
      };
    });
  }

  static async createServer(data: any, userId = 'default'): Promise<any> {
    const db = await getDb();
    const effUser = (userId || 'default').trim() || 'default';
    const rawHeaders =
      data.headers && typeof data.headers === 'object' && !Array.isArray(data.headers)
        ? (data.headers as Record<string, string>)
        : {};
    const encryptedHeaders =
      Object.keys(rawHeaders).length > 0 ? encryptRecord(rawHeaders, getMcpEncryptionSecret()) : {};

    const record = {
      id: crypto.randomUUID(),
      user_id: effUser,
      name: data.name,
      url: data.url,
      transport: data.transport || 'sse',
      description: data.description || '',
      headers: encryptedHeaders,
      is_public: data.is_public ?? false,
      is_system: false,
      is_active: true,
      created_at: utcNowIso(),
    };
    await db.collection('mcp_servers').insertOne({ ...record });
    return {
      ...record,
      headers: maskHeaders(rawHeaders),
    };
  }

  static async deleteServer(serverId: string, userId = 'default'): Promise<boolean> {
    const db = await getDb();
    const res = await db.collection('mcp_servers').deleteOne({
      $or: [{ id: serverId }, { name: serverId }],
      is_system: { $ne: true },
      user_id: userId,
    });
    return res.deletedCount > 0;
  }
}
