import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ApiKeyEntry,
  AppSettings,
  BenchmarkRunRecord,
  ChatMessage,
  Conversation,
  LocalModelEntry,
  PalPersona,
  StoredFile,
} from '@/src/types';

interface AetherNetDBSchema extends DBSchema {
  conversations: {
    key: string;
    value: Conversation;
    indexes: { 'by-updated': number };
  };
  messages: {
    key: string;
    value: ChatMessage;
    indexes: { 'by-conversation': string };
  };
  files: {
    key: string;
    value: StoredFile;
    indexes: { 'by-created': number };
  };
  api_keys: {
    key: string;
    value: ApiKeyEntry;
    indexes: { 'by-provider': string };
  };
  settings: {
    key: string;
    value: { id: string; value: AppSettings };
  };
  local_models: {
    key: string;
    value: LocalModelEntry;
    indexes: { 'by-created': number };
  };
  pals: {
    key: string;
    value: PalPersona;
    indexes: { 'by-created': number };
  };
  benchmarks: {
    key: string;
    value: BenchmarkRunRecord;
    indexes: { 'by-created': number };
  };
}

const DB_NAME = 'aethernet-ai-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<AetherNetDBSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<AetherNetDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AetherNetDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('conversations')) {
          const convStore = db.createObjectStore('conversations', { keyPath: 'id' });
          convStore.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('messages')) {
          const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
          msgStore.createIndex('by-conversation', 'conversationId');
        }
        if (!db.objectStoreNames.contains('files')) {
          const fileStore = db.createObjectStore('files', { keyPath: 'id' });
          fileStore.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('api_keys')) {
          const keyStore = db.createObjectStore('api_keys', { keyPath: 'id' });
          keyStore.createIndex('by-provider', 'providerId');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('local_models')) {
          const lmStore = db.createObjectStore('local_models', { keyPath: 'id' });
          lmStore.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('pals')) {
          const palStore = db.createObjectStore('pals', { keyPath: 'id' });
          palStore.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('benchmarks')) {
          const benchStore = db.createObjectStore('benchmarks', { keyPath: 'id' });
          benchStore.createIndex('by-created', 'createdAt');
        }
      },
    });
  }
  return dbPromise;
}

export const dbStorage = {
  async listConversations(): Promise<Conversation[]> {
    const db = await getDb();
    const all = await db.getAll('conversations');
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async saveConversation(conv: Conversation): Promise<void> {
    const db = await getDb();
    await db.put('conversations', conv);
  },

  async deleteConversation(conversationId: string): Promise<void> {
    const db = await getDb();
    const tx = db.transaction(['conversations', 'messages'], 'readwrite');
    await tx.objectStore('conversations').delete(conversationId);
    const msgIndex = tx.objectStore('messages').index('by-conversation');
    let cursor = await msgIndex.openCursor(IDBKeyRange.only(conversationId));
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
  },

  async clearAllConversations(): Promise<void> {
    const db = await getDb();
    const tx = db.transaction(['conversations', 'messages'], 'readwrite');
    await tx.objectStore('conversations').clear();
    await tx.objectStore('messages').clear();
    await tx.done;
  },

  async listMessages(conversationId: string): Promise<ChatMessage[]> {
    const db = await getDb();
    const msgs = await db.getAllFromIndex('messages', 'by-conversation', conversationId);
    return msgs.sort((a, b) => a.createdAt - b.createdAt);
  },

  async saveMessage(message: ChatMessage): Promise<void> {
    const db = await getDb();
    await db.put('messages', message);
  },

  async deleteMessagesAfter(conversationId: string, createdAtInclusive: number): Promise<void> {
    const db = await getDb();
    const tx = db.transaction('messages', 'readwrite');
    const idx = tx.store.index('by-conversation');
    let cursor = await idx.openCursor(IDBKeyRange.only(conversationId));
    while (cursor) {
      if (cursor.value.createdAt >= createdAtInclusive) {
        await cursor.delete();
      }
      cursor = await cursor.continue();
    }
    await tx.done;
  },

  async listFiles(): Promise<StoredFile[]> {
    const db = await getDb();
    const all = await db.getAll('files');
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async getFile(id: string): Promise<StoredFile | undefined> {
    const db = await getDb();
    return db.get('files', id);
  },

  async saveFile(file: StoredFile): Promise<void> {
    const db = await getDb();
    await db.put('files', file);
  },

  async deleteFile(id: string): Promise<void> {
    const db = await getDb();
    await db.delete('files', id);
  },

  async clearAllFiles(): Promise<void> {
    const db = await getDb();
    await db.clear('files');
  },

  async listApiKeys(): Promise<ApiKeyEntry[]> {
    const db = await getDb();
    const all = await db.getAll('api_keys');
    return all.sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
  },

  async saveApiKey(entry: ApiKeyEntry): Promise<void> {
    const db = await getDb();
    await db.put('api_keys', entry);
  },

  async deleteApiKey(id: string): Promise<void> {
    const db = await getDb();
    await db.delete('api_keys', id);
  },

  async getSettings(): Promise<AppSettings | null> {
    const db = await getDb();
    const record = await db.get('settings', 'app_settings');
    return record?.value ?? null;
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await getDb();
    await db.put('settings', { id: 'app_settings', value: settings });
  },

  async listLocalModels(): Promise<LocalModelEntry[]> {
    const db = await getDb();
    const all = await db.getAll('local_models');
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async saveLocalModel(model: LocalModelEntry): Promise<void> {
    const db = await getDb();
    await db.put('local_models', model);
  },

  async deleteLocalModel(id: string): Promise<void> {
    const db = await getDb();
    await db.delete('local_models', id);
  },

  async listPals(): Promise<PalPersona[]> {
    const db = await getDb();
    const all = await db.getAll('pals');
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async savePal(pal: PalPersona): Promise<void> {
    const db = await getDb();
    await db.put('pals', pal);
  },

  async deletePal(id: string): Promise<void> {
    const db = await getDb();
    await db.delete('pals', id);
  },

  async listBenchmarks(): Promise<BenchmarkRunRecord[]> {
    const db = await getDb();
    const all = await db.getAll('benchmarks');
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async saveBenchmark(record: BenchmarkRunRecord): Promise<void> {
    const db = await getDb();
    await db.put('benchmarks', record);
  },

  async clearBenchmarks(): Promise<void> {
    const db = await getDb();
    await db.clear('benchmarks');
  },
};
