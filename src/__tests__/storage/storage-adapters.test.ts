import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  buildSessionBlobKey,
  LocalFilesystemStorageAdapter,
  signAwsV4Request,
} from '../../system/storage';

describe('Pluggable Blob Storage Adapters', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const d of tempDirs.splice(0)) {
      await fs.rm(d, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('stores, reads, deletes, and cleans prefixes on LocalFilesystemStorageAdapter while blocking traversal', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-kit-storage-'));
    tempDirs.push(tmp);

    const adapter = new LocalFilesystemStorageAdapter(tmp);
    const key = buildSessionBlobKey('alice', 'sess_1', 'report.csv');
    await adapter.put(key, Buffer.from('a,b\n1,2\n', 'utf8'));

    const loaded = await adapter.get(key);
    assert.equal(loaded?.toString('utf8'), 'a,b\n1,2\n');

    await assert.rejects(() => adapter.get('../../etc/passwd'), /Invalid storage key/);

    const deletedCount = await adapter.deletePrefix('sessions/alice/sess_1/');
    assert.equal(deletedCount, 1);
    assert.equal(await adapter.get(key), null);
  });

  it('produces deterministic AWS SigV4 Authorization headers for S3-compatible requests', () => {
    const fixedDate = new Date('2026-11-30T12:00:00.000Z');
    const url = new URL('https://s3.us-east-1.amazonaws.com/my-bucket/sessions/alice/s1/chart.png');
    const h1 = signAwsV4Request({
      method: 'PUT',
      url,
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      body: Buffer.from('pngdata'),
      contentType: 'image/png',
      now: fixedDate,
    });
    const h2 = signAwsV4Request({
      method: 'PUT',
      url,
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      body: Buffer.from('pngdata'),
      contentType: 'image/png',
      now: fixedDate,
    });

    assert.equal(h1['x-amz-date'], '20261130T120000Z');
    assert.match(
      h1.Authorization,
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261130\/us-east-1\/s3\/aws4_request/
    );
    assert.equal(h1.Authorization, h2.Authorization);
  });
});
