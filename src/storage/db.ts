import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AppSettings,
  ChatRecord,
  ChunkRecord,
  DocumentRecord,
  KeyProviderId,
  KeyRecord,
  MessageRecord,
} from '../types';

const DB_NAME = 'keychat-local-db';
const DB_VERSION = 1;

interface KeyChatDB extends DBSchema {
  chats: {
    key: string;
    value: ChatRecord;
    indexes: { 'by-updated': number };
  };
  messages: {
    key: string;
    value: MessageRecord;
    indexes: { 'by-chat': string };
  };
  documents: {
    key: string;
    value: DocumentRecord;
    indexes: { 'by-created': number };
  };
  chunks: {
    key: string;
    value: ChunkRecord;
    indexes: { 'by-doc': string };
  };
  keys: {
    key: KeyProviderId;
    value: KeyRecord;
  };
  settings: {
    key: string;
    value: AppSettings;
  };
}

let dbPromise: Promise<IDBPDatabase<KeyChatDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<KeyChatDB>> {
  if (!dbPromise) {
    dbPromise = openDB<KeyChatDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('chats')) {
          const chatStore = db.createObjectStore('chats', { keyPath: 'id' });
          chatStore.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('messages')) {
          const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
          msgStore.createIndex('by-chat', 'chatId');
        }
        if (!db.objectStoreNames.contains('documents')) {
          const docStore = db.createObjectStore('documents', { keyPath: 'id' });
          docStore.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('chunks')) {
          const chunkStore = db.createObjectStore('chunks', { keyPath: 'id' });
          chunkStore.createIndex('by-doc', 'docId');
        }
        if (!db.objectStoreNames.contains('keys')) {
          db.createObjectStore('keys', { keyPath: 'providerId' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  theme: 'system',
  passphraseEnabled: false,
  firstRunDismissed: false,
};

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDB();
  const stored = await db.get('settings', 'app');
  return stored ? { ...DEFAULT_SETTINGS, ...stored } : { ...DEFAULT_SETTINGS };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const db = await getDB();
  const current = await loadSettings();
  const next: AppSettings = { ...current, ...patch, id: 'app' };
  await db.put('settings', next);
  return next;
}

export async function listChats(): Promise<ChatRecord[]> {
  const db = await getDB();
  const all = await db.getAll('chats');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveChat(chat: ChatRecord): Promise<void> {
  const db = await getDB();
  await db.put('chats', chat);
}

export async function deleteChatAndMessages(chatId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['chats', 'messages'], 'readwrite');
  await tx.objectStore('chats').delete(chatId);
  const msgIdx = tx.objectStore('messages').index('by-chat');
  const keys = await msgIdx.getAllKeys(chatId);
  for (const key of keys) {
    await tx.objectStore('messages').delete(key);
  }
  await tx.done;
}

export async function listMessagesForChat(chatId: string): Promise<MessageRecord[]> {
  const db = await getDB();
  const msgs = await db.getAllFromIndex('messages', 'by-chat', chatId);
  return msgs.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveMessage(msg: MessageRecord): Promise<void> {
  const db = await getDB();
  await db.put('messages', msg);
}

export async function deleteMessage(msgId: string): Promise<void> {
  const db = await getDB();
  await db.delete('messages', msgId);
}

export async function listDocuments(): Promise<DocumentRecord[]> {
  const db = await getDB();
  const docs = await db.getAll('documents');
  return docs.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveDocument(doc: DocumentRecord): Promise<void> {
  const db = await getDB();
  await db.put('documents', doc);
}

export async function saveChunks(chunks: ChunkRecord[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('chunks', 'readwrite');
  for (const chunk of chunks) {
    await tx.store.put(chunk);
  }
  await tx.done;
}

export async function getChunksForDoc(docId: string): Promise<ChunkRecord[]> {
  const db = await getDB();
  return db.getAllFromIndex('chunks', 'by-doc', docId);
}

export async function getAllChunks(): Promise<ChunkRecord[]> {
  const db = await getDB();
  return db.getAll('chunks');
}

export async function deleteChunksForDoc(docId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('chunks', 'readwrite');
  const idx = tx.store.index('by-doc');
  const keys = await idx.getAllKeys(docId);
  for (const key of keys) {
    await tx.store.delete(key);
  }
  await tx.done;
}

export async function deleteDocumentAndChunks(docId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['documents', 'chunks'], 'readwrite');
  await tx.objectStore('documents').delete(docId);
  const idx = tx.objectStore('chunks').index('by-doc');
  const keys = await idx.getAllKeys(docId);
  for (const key of keys) {
    await tx.objectStore('chunks').delete(key);
  }
  await tx.done;
}

export async function clearAllStores(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['chats', 'messages', 'documents', 'chunks', 'keys', 'settings'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('chats').clear(),
    tx.objectStore('messages').clear(),
    tx.objectStore('documents').clear(),
    tx.objectStore('chunks').clear(),
    tx.objectStore('keys').clear(),
    tx.objectStore('settings').clear(),
  ]);
  await tx.done;
}

export async function getStorageUsageEstimate(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  percent: number;
} | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    const usageBytes = est.usage ?? 0;
    const quotaBytes = est.quota ?? 0;
    const percent = quotaBytes > 0 ? Math.round((usageBytes / quotaBytes) * 100) : 0;
    return { usageBytes, quotaBytes, percent };
  } catch {
    return null;
  }
}
