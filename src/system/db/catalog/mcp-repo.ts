import crypto from 'node:crypto';
import { getDb, utcNowIso } from '../connection';

export class MCPServerRepository {
  static async listServers(userId?: string): Promise<any[]> {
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
    return docs.map(({ _id, ...rest }) => ({
      ...rest,
      id: rest.id || String(_id),
    }));
  }

  static async createServer(data: any, userId = 'default'): Promise<any> {
    const db = await getDb();
    const record = {
      id: crypto.randomUUID(),
      user_id: data.user_id || userId,
      name: data.name,
      url: data.url,
      transport: data.transport || 'sse',
      description: data.description || '',
      headers: data.headers || {},
      is_public: data.is_public ?? false,
      is_system: false,
      is_active: true,
      created_at: utcNowIso(),
    };
    await db.collection('mcp_servers').insertOne({ ...record });
    return record;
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
