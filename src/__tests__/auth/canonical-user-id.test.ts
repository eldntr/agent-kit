import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { Db } from 'mongodb';
import { NextRequest } from 'next/server';
import { resolveRequestAuth, SESSION_COOKIE_NAME, signSessionToken } from '../../server/http/auth';
import { appConfig } from '../../infra/config/env';
import { architectureAndCanonicalUsersMigration } from '../../infra/db/migrations/003_architecture_and_canonical_users';

function createMockMigrationDb(): {
  db: Db;
  collections: Map<string, any[]>;
  createdIndexes: Array<{ collection: string; name: string }>;
  droppedIndexes: Array<{ collection: string; name: string }>;
} {
  const collections = new Map<string, any[]>([
    ['users', [{ id: 'user_alice_001', username: 'alice' }]],
    [
      'sessions',
      [
        { id: 's1', user_id: 'alice' },
        { id: 's2', user_id: 'alice', owner_id: 'user_alice_001' },
      ],
    ],
    ['messages', [{ id: 'm1', user_id: 'alice' }]],
    ['session_files', []],
    ['user_memories', [{ id: 'mem1', user_id: 'alice', content: 'Prefer markdown' }]],
    ['automations', []],
    ['mcp_servers', []],
    ['skills', []],
    ['api_keys', []],
  ]);
  const createdIndexes: Array<{ collection: string; name: string }> = [];
  const droppedIndexes: Array<{ collection: string; name: string }> = [];

  const db = {
    collection: (name: string) => ({
      createIndex: async (_key: any, opts?: { name?: string }) => {
        createdIndexes.push({ collection: name, name: opts?.name || '' });
        return opts?.name || '';
      },
      dropIndex: async (indexName: string) => {
        droppedIndexes.push({ collection: name, name: indexName });
      },
      find: () => ({
        toArray: async () => collections.get(name) || [],
      }),
      updateMany: async (filter: Record<string, any>, update: Record<string, any>) => {
        const docs = collections.get(name) || [];
        let modifiedCount = 0;
        for (const d of docs) {
          const matchesUser = !filter.user_id || d.user_id === filter.user_id;
          const missingOwner = filter.$or
            ? d.owner_id === undefined || d.owner_id === null || d.owner_id === ''
            : true;
          const hasOwner = filter.owner_id?.$exists ? d.owner_id !== undefined : true;
          if (matchesUser && missingOwner && hasOwner) {
            if (update.$set) {
              Object.assign(d, update.$set);
              modifiedCount += 1;
            }
            if (update.$unset && 'owner_id' in update.$unset) {
              delete d.owner_id;
              modifiedCount += 1;
            }
          }
        }
        return { modifiedCount };
      },
    }),
  } as unknown as Db;

  return { db, collections, createdIndexes, droppedIndexes };
}

describe('Canonical immutable user.id & Migration 003', () => {
  const prevCanonicalFlag = process.env.AUTH_CANONICAL_USER_ID;

  afterEach(() => {
    if (prevCanonicalFlag === undefined) {
      delete process.env.AUTH_CANONICAL_USER_ID;
    } else {
      process.env.AUTH_CANONICAL_USER_ID = prevCanonicalFlag;
    }
  });

  it('populates canonicalUserId on cookie auth and respects opt-in AUTH_CANONICAL_USER_ID', async () => {
    const token = signSessionToken(
      { userId: 'user_alice_99', username: 'alice' },
      appConfig.auth.sessionSecret,
      3600
    );
    const req = new NextRequest('http://localhost/api/v1/sessions', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });

    delete process.env.AUTH_CANONICAL_USER_ID;
    const legacyAuth = await resolveRequestAuth(req, undefined, undefined, {
      checkRevoked: async () => false,
    });
    assert.equal(legacyAuth.authenticated, true);
    assert.equal(legacyAuth.userId, 'alice');
    assert.equal(legacyAuth.canonicalUserId, 'user_alice_99');

    process.env.AUTH_CANONICAL_USER_ID = 'true';
    const canonicalAuth = await resolveRequestAuth(req, undefined, undefined, {
      checkRevoked: async () => false,
    });
    assert.equal(canonicalAuth.authenticated, true);
    assert.equal(canonicalAuth.userId, 'user_alice_99');
    assert.equal(canonicalAuth.canonicalUserId, 'user_alice_99');
  });

  it('runs migration 003 up() idempotently and reverses cleanly in down()', async () => {
    const { db, collections, createdIndexes, droppedIndexes } = createMockMigrationDb();

    await architectureAndCanonicalUsersMigration.up(db);
    assert.ok(
      createdIndexes.some(
        (i) => i.collection === 'user_memories' && i.name === 'idx_user_memories_content_text'
      )
    );
    assert.equal(collections.get('sessions')?.[0].owner_id, 'user_alice_001');
    assert.equal(collections.get('messages')?.[0].owner_id, 'user_alice_001');
    assert.equal(collections.get('user_memories')?.[0].owner_id, 'user_alice_001');

    // Re-running up() stays idempotent
    await architectureAndCanonicalUsersMigration.up(db);
    assert.equal(collections.get('sessions')?.[0].owner_id, 'user_alice_001');

    await architectureAndCanonicalUsersMigration.down?.(db);
    assert.ok(
      droppedIndexes.some(
        (i) => i.collection === 'user_memories' && i.name === 'idx_user_memories_content_text'
      )
    );
    assert.equal(collections.get('sessions')?.[0].owner_id, undefined);
  });
});
