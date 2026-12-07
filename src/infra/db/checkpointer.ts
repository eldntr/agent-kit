import { MongoDBSaver } from '@langchain/langgraph-checkpoint-mongodb';
import { appConfig } from '../config/env';
import { getDb, getMongoClient } from './connection';

export const LANGGRAPH_CHECKPOINT_COLLECTION = 'langgraph_checkpoints';
export const LANGGRAPH_CHECKPOINT_WRITES_COLLECTION = 'langgraph_checkpoint_writes';

const CHECKPOINT_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface PendingInterruptItem {
  approval_id: string;
  tool: string;
  input: Record<string, unknown>;
  tool_call_id?: string;
  status: 'pending';
}

declare global {
  // eslint-disable-next-line no-var
  var _langGraphCheckpointer: MongoDBSaver | undefined;
  // eslint-disable-next-line no-var
  var _langGraphCheckpointerInit: Promise<MongoDBSaver> | undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns a singleton LangGraph `MongoDBSaver` reusing the application MongoClient pool.
 */
export async function getLangGraphCheckpointer(): Promise<MongoDBSaver> {
  if (global._langGraphCheckpointer) {
    return global._langGraphCheckpointer;
  }

  if (!global._langGraphCheckpointerInit) {
    global._langGraphCheckpointerInit = (async () => {
      await getDb();
      const client = await getMongoClient();
      const saver = new MongoDBSaver({
        client,
        dbName: appConfig.db.databaseName,
        checkpointCollectionName: LANGGRAPH_CHECKPOINT_COLLECTION,
        checkpointWritesCollectionName: LANGGRAPH_CHECKPOINT_WRITES_COLLECTION,
        ttl: CHECKPOINT_TTL_SECONDS,
      });
      await saver.setup().catch(() => {});
      global._langGraphCheckpointer = saver;
      return saver;
    })().catch((err) => {
      global._langGraphCheckpointerInit = undefined;
      throw err;
    });
  }

  return global._langGraphCheckpointerInit;
}

/**
 * Reads unresolved HITL interrupts directly from LangGraph's MongoDB checkpointer tuple.
 */
export async function getPendingInterruptsForThread(
  threadId: string
): Promise<PendingInterruptItem[]> {
  const cleanId = (threadId || '').trim();
  if (!cleanId) return [];
  const saver = await getLangGraphCheckpointer();
  const tuple = await saver.getTuple({ configurable: { thread_id: cleanId } });
  if (!tuple?.pendingWrites?.length) return [];

  const pending: PendingInterruptItem[] = [];
  for (const [, channel, value] of tuple.pendingWrites) {
    if (channel !== '__interrupt__') continue;
    const items = Array.isArray(value) ? value : [value];
    for (const intr of items) {
      if (!intr || typeof intr !== 'object') continue;
      const intrObj = intr as { id?: unknown; value?: unknown };
      const raw = ((intrObj.value && typeof intrObj.value === 'object' ? intrObj.value : intrObj) ||
        {}) as Record<string, any>;
      const toolCallId =
        typeof raw.tool_call_id === 'string'
          ? raw.tool_call_id
          : typeof raw.toolCallId === 'string'
            ? raw.toolCallId
            : undefined;
      pending.push({
        approval_id: String(intrObj.id || toolCallId || 'hitl'),
        tool: String(raw.name || raw.tool || 'tool'),
        input: (raw.args || raw.input || {}) as Record<string, unknown>,
        ...(toolCallId ? { tool_call_id: toolCallId } : {}),
        status: 'pending',
      });
    }
  }
  return pending;
}

/**
 * Removes all LangGraph checkpoints and writes belonging to `sessionId` (`<sessionId>` or `<sessionId>:<turnId>`).
 */
export async function deleteSessionCheckpoints(sessionId: string): Promise<void> {
  const cleanSessionId = (sessionId || '').trim();
  if (!cleanSessionId) return;
  const db = await getDb();
  const threadPattern = new RegExp(`^${escapeRegExp(cleanSessionId)}(?::|$)`);
  await Promise.all([
    db.collection(LANGGRAPH_CHECKPOINT_COLLECTION).deleteMany({ thread_id: threadPattern }),
    db.collection(LANGGRAPH_CHECKPOINT_WRITES_COLLECTION).deleteMany({ thread_id: threadPattern }),
  ]);
}
