import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlobStorageAdapter } from './types';

export class LocalFilesystemStorageAdapter implements BlobStorageAdapter {
  public readonly provider = 'local' as const;
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(key: string): string {
    const cleanKey = key.replace(/^\/+/, '');
    if (!cleanKey || cleanKey.split('/').some((seg) => seg === '..' || seg === '.')) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const target = path.resolve(this.rootDir, cleanKey);
    if (target !== this.rootDir && !target.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new Error(`Storage key escapes root directory: ${key}`);
    }
    return target;
  }

  public async put(key: string, data: Buffer): Promise<void> {
    const target = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
  }

  public async get(key: string): Promise<Buffer | null> {
    const target = this.resolveSafePath(key);
    try {
      return await fs.readFile(target);
    } catch (err: any) {
      if (err?.code === 'ENOENT') return null;
      throw err;
    }
  }

  public async delete(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    try {
      await fs.unlink(target);
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  public async deletePrefix(prefix: string): Promise<number> {
    const cleanPrefix = prefix.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!cleanPrefix) return 0;
    const targetDir = this.resolveSafePath(cleanPrefix);
    try {
      const stat = await fs.stat(targetDir);
      if (stat.isDirectory()) {
        const entries = await fs.readdir(targetDir);
        await fs.rm(targetDir, { recursive: true, force: true });
        return entries.length;
      }
      await fs.unlink(targetDir);
      return 1;
    } catch (err: any) {
      if (err?.code === 'ENOENT') return 0;
      throw err;
    }
  }
}
