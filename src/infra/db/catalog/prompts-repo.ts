import { TtlCache } from '../../cache/ttl-cache';
import { getDb, utcNowIso } from '../connection';
import { seedPrompts } from '../seed';

const promptCache = new TtlCache<string>({ ttlMs: 45_000, maxEntries: 64 });

export class PromptsRepository {
  static async getPrompt(name: string): Promise<string> {
    return promptCache.getOrSet(name, async () => {
      const db = await getDb();
      let doc = await db.collection('prompts').findOne({ name });
      if (!doc) {
        await seedPrompts(db);
        doc = await db.collection('prompts').findOne({ name });
      }
      if (doc && typeof doc.content === 'string') {
        return doc.content;
      }
      throw new Error(`Prompt '${name}' not found in MongoDB.`);
    });
  }

  static async savePrompt(name: string, content: string): Promise<boolean> {
    const db = await getDb();
    const now = utcNowIso();
    await db.collection('prompts').updateOne(
      { name },
      {
        $set: {
          content,
          updated_at: now,
        },
      },
      { upsert: true }
    );
    promptCache.set(name, content);
    return true;
  }

  static invalidateCache(): void {
    promptCache.clear();
  }
}
