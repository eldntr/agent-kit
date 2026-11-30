import type { Db } from 'mongodb';
import type { DbMigration } from './types';

const TENANT_SCOPED_COLLECTIONS = [
  'sessions',
  'messages',
  'session_files',
  'user_memories',
  'automations',
  'mcp_servers',
  'skills',
  'api_keys',
] as const;

const OWNER_INDEXED_COLLECTIONS: ReadonlyArray<{ collection: string; name: string }> = [
  { collection: 'sessions', name: 'idx_sessions_owner_updated' },
  { collection: 'automations', name: 'idx_automations_owner_created' },
  { collection: 'user_memories', name: 'idx_user_memories_owner_updated' },
  { collection: 'api_keys', name: 'idx_api_keys_owner' },
];

export const architectureAndCanonicalUsersMigration: DbMigration = {
  id: '003_architecture_and_canonical_users',
  description:
    'Adds full-text search index on user_memories.content and idempotently backfills immutable canonical owner_id from users.id.',

  async up(db: Db): Promise<void> {
    await db
      .collection('user_memories')
      .createIndex(
        { content: 'text' },
        { name: 'idx_user_memories_content_text', default_language: 'none' }
      );

    const users = await db
      .collection('users')
      .find({}, { projection: { id: 1, username: 1 } })
      .toArray();

    for (const user of users) {
      const username = typeof user.username === 'string' ? user.username.trim().toLowerCase() : '';
      const canonicalId = typeof user.id === 'string' ? user.id.trim() : '';
      if (!username || !canonicalId) continue;

      for (const collectionName of TENANT_SCOPED_COLLECTIONS) {
        await db.collection(collectionName).updateMany(
          {
            user_id: username,
            $or: [{ owner_id: { $exists: false } }, { owner_id: null }, { owner_id: '' }],
          },
          { $set: { owner_id: canonicalId } }
        );
      }
    }

    for (const entry of OWNER_INDEXED_COLLECTIONS) {
      await db
        .collection(entry.collection)
        .createIndex({ owner_id: 1 }, { name: entry.name, sparse: true });
    }
  },

  async down(db: Db): Promise<void> {
    try {
      await db.collection('user_memories').dropIndex('idx_user_memories_content_text');
    } catch {
      // Index may already be dropped
    }

    for (const entry of OWNER_INDEXED_COLLECTIONS) {
      try {
        await db.collection(entry.collection).dropIndex(entry.name);
      } catch {
        // Index may already be dropped
      }
    }

    for (const collectionName of TENANT_SCOPED_COLLECTIONS) {
      await db
        .collection(collectionName)
        .updateMany({ owner_id: { $exists: true } }, { $unset: { owner_id: '' } });
    }
  },
};
