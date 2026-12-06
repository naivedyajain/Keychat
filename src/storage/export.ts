import type {
  AppSettings,
  ChatRecord,
  DocumentRecord,
  KeyRecord,
  MessageRecord,
} from '../types';
import { clearAllStores, getDB, loadSettings } from './db';
import { getRawApiKey, lockSessionVault } from './keys';

export interface KeyChatExportPayload {
  version: 1;
  exportedAt: number;
  includesKeys: boolean;
  settings: Omit<
    AppSettings,
    'passphraseSalt' | 'passphraseVerifier' | 'passphraseVerifierIv'
  >;
  chats: ChatRecord[];
  messages: MessageRecord[];
  documents: DocumentRecord[];
  keys?: Array<{
    providerId: KeyRecord['providerId'];
    value: string;
    prefix: string;
    last4: string;
    status: KeyRecord['status'];
    verifiedAt?: number;
  }>;
}

export async function exportAllData(includeKeys: boolean): Promise<KeyChatExportPayload> {
  const db = await getDB();
  const [settings, chats, messages, documents, rawKeyRecords] = await Promise.all([
    loadSettings(),
    db.getAll('chats'),
    db.getAll('messages'),
    db.getAll('documents'),
    includeKeys ? db.getAll('keys') : Promise.resolve([]),
  ]);

  const safeSettings = {
    id: settings.id,
    theme: settings.theme,
    lastModel: settings.lastModel,
    embeddingProvider: settings.embeddingProvider,
    passphraseEnabled: false,
    firstRunDismissed: settings.firstRunDismissed,
    googleClientIdOverride: settings.googleClientIdOverride,
  };

  let exportedKeys: KeyChatExportPayload['keys'] = undefined;
  if (includeKeys && rawKeyRecords.length > 0) {
    exportedKeys = [];
    for (const rec of rawKeyRecords) {
      const plain = await getRawApiKey(rec.providerId);
      if (plain) {
        exportedKeys.push({
          providerId: rec.providerId,
          value: plain,
          prefix: rec.prefix,
          last4: rec.last4,
          status: rec.status,
          verifiedAt: rec.verifiedAt,
        });
      }
    }
  }

  return {
    version: 1,
    exportedAt: Date.now(),
    includesKeys: Boolean(includeKeys),
    settings: safeSettings,
    chats,
    messages,
    documents,
    ...(exportedKeys ? { keys: exportedKeys } : {}),
  };
}

export function triggerJsonDownload(data: KeyChatExportPayload): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `keychat-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function importAllData(jsonText: string): Promise<{
  chatsImported: number;
  messagesImported: number;
  documentsImported: number;
  keysImported: number;
}> {
  let parsed: KeyChatExportPayload;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.chats)) {
    throw new Error('File does not match the KeyChat backup format.');
  }

  const db = await getDB();
  const tx = db.transaction(['chats', 'messages', 'documents', 'settings'], 'readwrite');

  for (const chat of parsed.chats) {
    if (chat?.id) await tx.objectStore('chats').put(chat);
  }
  for (const msg of parsed.messages || []) {
    if (msg?.id && msg?.chatId) await tx.objectStore('messages').put(msg);
  }
  for (const doc of parsed.documents || []) {
    if (doc?.id) {
      // Imported documents metadata don't carry binary vectors, mark status clearly
      await tx.objectStore('documents').put({
        ...doc,
        status: doc.status === 'ready' ? 'failed' : doc.status,
        errorMessage:
          doc.status === 'ready'
            ? 'Metadata imported — re-upload file to rebuild local search vectors.'
            : doc.errorMessage,
      });
    }
  }
  if (parsed.settings) {
    const existing = await tx.objectStore('settings').get('app');
    await tx.objectStore('settings').put({
      ...(existing || { id: 'app', theme: 'system', passphraseEnabled: false, firstRunDismissed: true }),
      theme: parsed.settings.theme ?? existing?.theme ?? 'system',
      lastModel: parsed.settings.lastModel ?? existing?.lastModel,
      embeddingProvider: parsed.settings.embeddingProvider ?? existing?.embeddingProvider,
      googleClientIdOverride:
        parsed.settings.googleClientIdOverride ?? existing?.googleClientIdOverride,
      id: 'app',
    });
  }
  await tx.done;

  let keysImported = 0;
  if (Array.isArray(parsed.keys) && parsed.keys.length > 0) {
    const { saveApiKey } = await import('./keys');
    for (const k of parsed.keys) {
      if (k?.providerId && k?.value) {
        await saveApiKey(k.providerId, k.value, k.status || 'valid');
        keysImported++;
      }
    }
  }

  return {
    chatsImported: parsed.chats.length,
    messagesImported: (parsed.messages || []).length,
    documentsImported: (parsed.documents || []).length,
    keysImported,
  };
}

export async function deleteAllLocalData(): Promise<void> {
  lockSessionVault();
  await clearAllStores();
  try {
    localStorage.removeItem('keychat-theme');
  } catch {
    // ignore storage errors
  }
}
