import { create } from 'zustand';
import type {
  AppSettings,
  AppView,
  ChatRecord,
  DocumentRecord,
  EmbeddingProviderId,
  KeyMetadata,
  KeyProviderId,
  LLMProviderId,
  MessageRecord,
  ModelInfo,
  NeutralMessage,
  SettingsTab,
  ThemePreference,
} from '../types';
import { runAgentLoop } from '../agent/loop';
import {
  checkGmailEnvStatus,
  clearGmailSession,
  connectGmailImap,
  isGmailSessionConfigured,
} from '../integrations/gmail';
import { validateTavilyKey } from '../integrations/tavily';
import {
  checkServerGeminiStatus,
  FALLBACK_MODELS,
  getProviderAdapter,
  LLM_PROVIDER_IDS,
} from '../providers';
import { indexUploadedDocument } from '../rag';
import {
  DEFAULT_SETTINGS,
  deleteChatAndMessages,
  deleteDocumentAndChunks,
  deleteMessage,
  listChats,
  listDocuments,
  listMessagesForChat,
  loadSettings,
  saveChat,
  saveMessage,
  saveSettings,
} from '../storage/db';
import {
  deleteAllLocalData,
  exportAllData,
  importAllData,
  triggerJsonDownload,
} from '../storage/export';
import {
  deleteApiKey,
  disablePassphraseProtection,
  enablePassphraseProtection,
  getRawApiKey,
  isSessionUnlocked,
  listKeyMetadata,
  lockSessionVault,
  saveApiKey,
  unlockSessionVault,
  updateKeyStatus,
} from '../storage/keys';
import { generateId } from '../utils/tokens';

const EMPTY_KEYS: Record<KeyProviderId, KeyMetadata> = {
  anthropic: { providerId: 'anthropic', masked: '', status: 'not_set', encrypted: false },
  openai: { providerId: 'openai', masked: '', status: 'not_set', encrypted: false },
  gemini: { providerId: 'gemini', masked: '', status: 'not_set', encrypted: false },
  xai: { providerId: 'xai', masked: '', status: 'not_set', encrypted: false },
  tavily: { providerId: 'tavily', masked: '', status: 'not_set', encrypted: false },
};

let activeAbortController: AbortController | null = null;

function applyThemeToDom(pref: ThemePreference): 'light' | 'dark' {
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved: 'light' | 'dark' =
    pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref;

  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }
  try {
    localStorage.setItem('keychat-theme', pref);
  } catch {
    // ignore
  }
  return resolved;
}

export function isProviderAvailable(
  providerId: LLMProviderId,
  keys: Record<KeyProviderId, KeyMetadata>,
  serverGeminiAvailable: boolean
): boolean {
  if (keys[providerId]?.status === 'valid') return true;
  return providerId === 'gemini' && serverGeminiAvailable && keys.gemini?.status !== 'invalid';
}

function pickDefaultModel(
  keys: Record<KeyProviderId, KeyMetadata>,
  modelsByProvider: Record<LLMProviderId, ModelInfo[]>,
  serverGeminiAvailable: boolean,
  preferred?: { providerId: LLMProviderId; modelId: string }
): { providerId: LLMProviderId; modelId: string } | null {
  if (preferred && isProviderAvailable(preferred.providerId, keys, serverGeminiAvailable)) {
    const providerModels = modelsByProvider[preferred.providerId] || FALLBACK_MODELS[preferred.providerId];
    if (providerModels.some((m) => m.id === preferred.modelId)) {
      return preferred;
    }
    if (providerModels[0]) {
      return { providerId: preferred.providerId, modelId: providerModels[0].id };
    }
  }
  for (const pid of LLM_PROVIDER_IDS) {
    if (isProviderAvailable(pid, keys, serverGeminiAvailable)) {
      const list = modelsByProvider[pid]?.length ? modelsByProvider[pid] : FALLBACK_MODELS[pid];
      return { providerId: pid, modelId: list[0].id };
    }
  }
  return null;
}

function resolveEmbeddingProvider(
  keys: Record<KeyProviderId, KeyMetadata>,
  serverGeminiAvailable: boolean,
  preferred?: EmbeddingProviderId
): EmbeddingProviderId | undefined {
  if (preferred && isProviderAvailable(preferred, keys, serverGeminiAvailable)) return preferred;
  if (keys.openai?.status === 'valid') return 'openai';
  if (isProviderAvailable('gemini', keys, serverGeminiAvailable)) return 'gemini';
  return undefined;
}

function buildNeutralHistory(messages: MessageRecord[]): NeutralMessage[] {
  const out: NeutralMessage[] = [];
  for (const msg of messages) {
    if (msg.error && msg.role === 'assistant') {
      const hasText = msg.content.some((b) => b.type === 'text' && b.text.trim());
      if (!hasText) continue;
    }
    const textBlocks = msg.content.filter(
      (b): b is { type: 'text'; text: string } => b.type === 'text' && b.text.trim().length > 0
    );
    if (textBlocks.length === 0) continue;
    out.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: textBlocks,
    });
  }
  return out;
}

export interface AppState {
  initialized: boolean;
  view: AppView;
  settingsTab: SettingsTab;
  sidebarOpen: boolean;
  chatSearch: string;

  settings: AppSettings;
  resolvedTheme: 'light' | 'dark';
  vaultLocked: boolean;

  keys: Record<KeyProviderId, KeyMetadata>;
  serverGeminiAvailable: boolean;
  modelsByProvider: Record<LLMProviderId, ModelInfo[]>;
  loadingModels: Partial<Record<LLMProviderId, boolean>>;

  chats: ChatRecord[];
  activeChatId: string | null;
  messages: MessageRecord[];
  isStreaming: boolean;
  streamingMessageId: string | null;

  documents: DocumentRecord[];

  gmailConnected: boolean;
  gmailEmail: string | null;
  gmailMailbox: string | null;
  gmailTotalMessages: number | null;
  gmailConnecting: boolean;
  gmailError: string | null;
  gmailHint: string | null;

  toast: { id: number; message: string; tone?: 'info' | 'success' | 'error' } | null;

  // Actions
  initApp: () => Promise<void>;
  setView: (view: AppView, settingsTab?: SettingsTab) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  setSidebarOpen: (open: boolean) => void;
  setChatSearch: (q: string) => void;
  setTheme: (theme: ThemePreference) => Promise<void>;
  toggleThemeQuick: () => Promise<void>;
  dismissFirstRun: () => Promise<void>;
  showToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;

  // Vault & Keys
  refreshModelsForProvider: (providerId: LLMProviderId) => Promise<void>;
  refreshAllValidModels: () => Promise<void>;
  saveAndTestKey: (
    providerId: KeyProviderId,
    rawKey: string
  ) => Promise<{ ok: boolean; error?: string }>;
  testSavedKey: (providerId: KeyProviderId) => Promise<{ ok: boolean; error?: string }>;
  removeKey: (providerId: KeyProviderId) => Promise<void>;
  enablePassphrase: (passphrase: string) => Promise<void>;
  disablePassphrase: () => Promise<void>;
  unlockVault: (passphrase: string) => Promise<boolean>;
  lockVault: () => void;

  // Chats & Messaging
  createNewChat: () => Promise<ChatRecord>;
  selectChat: (chatId: string) => Promise<void>;
  renameChat: (chatId: string, title: string) => Promise<void>;
  deleteChat: (chatId: string) => Promise<void>;
  setActiveChatModel: (providerId: LLMProviderId, modelId: string) => Promise<void>;
  toggleActiveChatSource: (source: 'web' | 'docs' | 'gmail') => Promise<void>;
  setActiveChatDocFilter: (docIds: string[]) => Promise<void>;
  sendMessage: (text: string) => Promise<void>;
  stopStreaming: () => void;
  regenerateLastResponse: () => Promise<void>;
  editAndResendLastUserMessage: (newText: string) => Promise<void>;

  // Documents
  uploadDocument: (file: File) => Promise<void>;
  removeDocument: (docId: string) => Promise<void>;
  setEmbeddingProvider: (provider: EmbeddingProviderId) => Promise<void>;

  // Gmail (IMAP read-only)
  connectGmail: (email: string, appPassword: string) => Promise<boolean>;
  disconnectGmail: () => Promise<void>;

  // Data
  exportBackup: (includeKeys: boolean) => Promise<void>;
  importBackup: (jsonText: string) => Promise<{
    chatsImported: number;
    messagesImported: number;
    documentsImported: number;
    keysImported: number;
  }>;
  wipeAllData: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  view: 'chat',
  settingsTab: 'keys',
  sidebarOpen: false,
  chatSearch: '',

  settings: DEFAULT_SETTINGS,
  resolvedTheme: 'light',
  vaultLocked: false,

  keys: { ...EMPTY_KEYS },
  serverGeminiAvailable: false,
  modelsByProvider: {
    anthropic: [...FALLBACK_MODELS.anthropic],
    openai: [...FALLBACK_MODELS.openai],
    gemini: [...FALLBACK_MODELS.gemini],
    xai: [...FALLBACK_MODELS.xai],
  },
  loadingModels: {},

  chats: [],
  activeChatId: null,
  messages: [],
  isStreaming: false,
  streamingMessageId: null,

  documents: [],

  gmailConnected: false,
  gmailEmail: null,
  gmailMailbox: null,
  gmailTotalMessages: null,
  gmailConnecting: false,
  gmailError: null,
  gmailHint: null,

  toast: null,

  showToast: (message, tone = 'info') => {
    const id = Date.now();
    set({ toast: { id, message, tone } });
    setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 4200);
  },

  clearToast: () => set({ toast: null }),

  initApp: async () => {
    const [settings, keys, chats, documents, envGmail, serverGeminiAvailable] = await Promise.all([
      loadSettings(),
      listKeyMetadata(),
      listChats(),
      listDocuments(),
      checkGmailEnvStatus(),
      checkServerGeminiStatus(),
    ]);

    const resolvedTheme = applyThemeToDom(settings.theme);
    const vaultLocked = Boolean(settings.passphraseEnabled && !isSessionUnlocked());

    let activeChatId: string | null = null;
    let messages: MessageRecord[] = [];
    if (chats.length > 0) {
      activeChatId = chats[0].id;
      messages = await listMessagesForChat(activeChatId);
    }

    const effectiveEmbedding = resolveEmbeddingProvider(
      keys,
      serverGeminiAvailable,
      settings.embeddingProvider
    );
    const syncedSettings =
      effectiveEmbedding && effectiveEmbedding !== settings.embeddingProvider
        ? await saveSettings({ embeddingProvider: effectiveEmbedding })
        : settings;

    set({
      initialized: true,
      settings: syncedSettings,
      resolvedTheme,
      vaultLocked,
      keys,
      serverGeminiAvailable,
      chats,
      activeChatId,
      messages,
      documents,
      gmailConnected: envGmail.configured || isGmailSessionConfigured(),
      gmailEmail: envGmail.email,
    });

    if (typeof window !== 'undefined') {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      media.addEventListener('change', () => {
        const currentPref = get().settings.theme;
        if (currentPref === 'system') {
          set({ resolvedTheme: applyThemeToDom('system') });
        }
      });
    }

    if (!vaultLocked || serverGeminiAvailable) {
      void get().refreshAllValidModels();
    }
  },

  setView: (view, settingsTab) =>
    set((s) => ({
      view,
      settingsTab: settingsTab ?? s.settingsTab,
      sidebarOpen: false,
    })),

  setSettingsTab: (settingsTab) => set({ settingsTab }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setChatSearch: (chatSearch) => set({ chatSearch }),

  setTheme: async (theme) => {
    const resolvedTheme = applyThemeToDom(theme);
    const next = await saveSettings({ theme });
    set({ settings: next, resolvedTheme });
  },

  toggleThemeQuick: async () => {
    const nextTheme: ThemePreference = get().resolvedTheme === 'dark' ? 'light' : 'dark';
    await get().setTheme(nextTheme);
  },

  dismissFirstRun: async () => {
    const next = await saveSettings({ firstRunDismissed: true });
    set({ settings: next });
  },

  refreshModelsForProvider: async (providerId) => {
    const { keys, vaultLocked, serverGeminiAvailable } = get();
    if (!isProviderAvailable(providerId, keys, serverGeminiAvailable)) return;

    const usingServerGeminiOnly =
      providerId === 'gemini' && serverGeminiAvailable && keys.gemini.status === 'not_set';
    if (vaultLocked && !usingServerGeminiOnly) return;

    set((s) => ({ loadingModels: { ...s.loadingModels, [providerId]: true } }));
    try {
      const rawKey = usingServerGeminiOnly ? '' : await getRawApiKey(providerId);
      if (!rawKey && !(providerId === 'gemini' && serverGeminiAvailable)) return;
      const adapter = getProviderAdapter(providerId);
      const list = await adapter.listModels(rawKey || '');
      set((s) => ({
        modelsByProvider: { ...s.modelsByProvider, [providerId]: list },
      }));
    } catch {
      // keep fallback list
    } finally {
      set((s) => ({ loadingModels: { ...s.loadingModels, [providerId]: false } }));
    }
  },

  refreshAllValidModels: async () => {
    const { keys, serverGeminiAvailable } = get();
    await Promise.all(
      LLM_PROVIDER_IDS.filter((pid) =>
        isProviderAvailable(pid, keys, serverGeminiAvailable)
      ).map((pid) => get().refreshModelsForProvider(pid))
    );
  },

  saveAndTestKey: async (providerId, rawKey) => {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      return { ok: false, error: 'Please paste an API key first.' };
    }

    let result: { ok: boolean; error?: string };
    if (providerId === 'tavily') {
      result = await validateTavilyKey(trimmed);
    } else {
      const adapter = getProviderAdapter(providerId);
      result = await adapter.validateKey(trimmed);
    }

    const meta = await saveApiKey(
      providerId,
      trimmed,
      result.ok ? 'valid' : 'invalid',
      result.ok ? undefined : result.error
    );

    const updatedKeys = { ...get().keys, [providerId]: meta };
    set({ keys: updatedKeys });

    if (result.ok) {
      if (providerId !== 'tavily') {
        await get().refreshModelsForProvider(providerId);
        // Auto-select embedding provider if none set yet
        if (
          (providerId === 'openai' || providerId === 'gemini') &&
          !get().settings.embeddingProvider
        ) {
          const nextSettings = await saveSettings({ embeddingProvider: providerId });
          set({ settings: nextSettings });
        }
        // If current chat has no valid provider model selected, assign this one
        const activeChat = get().chats.find((c) => c.id === get().activeChatId);
        const providerModels = get().modelsByProvider[providerId] || FALLBACK_MODELS[providerId];
        if (
          activeChat &&
          !isProviderAvailable(activeChat.providerId, updatedKeys, get().serverGeminiAvailable) &&
          providerModels[0]
        ) {
          await get().setActiveChatModel(providerId, providerModels[0].id);
        } else if (!get().settings.lastModel && providerModels[0]) {
          const nextSettings = await saveSettings({
            lastModel: { providerId, modelId: providerModels[0].id },
          });
          set({ settings: nextSettings });
        }
      }
      get().showToast('API key verified and saved locally.', 'success');
    }

    return result;
  },

  testSavedKey: async (providerId) => {
    let rawKey: string | null = null;
    try {
      rawKey = await getRawApiKey(providerId);
    } catch {
      return { ok: false, error: 'Unlock your key vault with your passphrase first.' };
    }
    if (!rawKey) {
      return { ok: false, error: 'No key saved for this provider.' };
    }

    let result: { ok: boolean; error?: string };
    if (providerId === 'tavily') {
      result = await validateTavilyKey(rawKey);
    } else {
      result = await getProviderAdapter(providerId).validateKey(rawKey);
    }

    const updated = await updateKeyStatus(
      providerId,
      result.ok ? 'valid' : 'invalid',
      result.ok ? undefined : result.error
    );
    if (updated) {
      set((s) => ({ keys: { ...s.keys, [providerId]: updated } }));
    }
    if (result.ok && providerId !== 'tavily') {
      await get().refreshModelsForProvider(providerId);
    }
    return result;
  },

  removeKey: async (providerId) => {
    await deleteApiKey(providerId);
    const nextKeys = {
      ...get().keys,
      [providerId]: {
        providerId,
        masked: '',
        status: 'not_set' as const,
        encrypted: false,
      },
    };
    set({ keys: nextKeys });

    if (providerId === 'openai' || providerId === 'gemini') {
      const nextEmb = resolveEmbeddingProvider(
        nextKeys,
        get().serverGeminiAvailable,
        get().settings.embeddingProvider
      );
      if (nextEmb !== get().settings.embeddingProvider) {
        const nextSettings = await saveSettings({ embeddingProvider: nextEmb });
        set({ settings: nextSettings });
      }
      if (providerId === 'gemini' && get().serverGeminiAvailable) {
        void get().refreshModelsForProvider('gemini');
      }
    }
    get().showToast('API key removed from this browser.', 'info');
  },

  enablePassphrase: async (passphrase) => {
    await enablePassphraseProtection(passphrase);
    const [settings, keys] = await Promise.all([loadSettings(), listKeyMetadata()]);
    set({ settings, keys, vaultLocked: false });
    get().showToast('Passphrase encryption enabled for saved keys.', 'success');
  },

  disablePassphrase: async () => {
    await disablePassphraseProtection();
    const [settings, keys] = await Promise.all([loadSettings(), listKeyMetadata()]);
    set({ settings, keys, vaultLocked: false });
    get().showToast('Passphrase encryption turned off.', 'info');
  },

  unlockVault: async (passphrase) => {
    const ok = await unlockSessionVault(passphrase);
    if (ok) {
      set({ vaultLocked: false });
      void get().refreshAllValidModels();
      get().showToast('Key vault unlocked for this session.', 'success');
    }
    return ok;
  },

  lockVault: () => {
    lockSessionVault();
    if (get().settings.passphraseEnabled) {
      set({ vaultLocked: true });
    }
  },

  createNewChat: async () => {
    const { keys, modelsByProvider, settings, serverGeminiAvailable } = get();
    const chosen = pickDefaultModel(
      keys,
      modelsByProvider,
      serverGeminiAvailable,
      settings.lastModel
    ) || {
      providerId: 'gemini' as LLMProviderId,
      modelId: FALLBACK_MODELS.gemini[0].id,
    };

    const now = Date.now();
    const chat: ChatRecord = {
      id: generateId(),
      title: 'New chat',
      createdAt: now,
      updatedAt: now,
      providerId: chosen.providerId,
      modelId: chosen.modelId,
      toggles: { web: false, docs: false, gmail: false },
      docFilter: [],
    };

    await saveChat(chat);
    set((s) => ({
      chats: [chat, ...s.chats],
      activeChatId: chat.id,
      messages: [],
      view: 'chat',
      sidebarOpen: false,
    }));
    return chat;
  },

  selectChat: async (chatId) => {
    if (get().isStreaming) {
      get().stopStreaming();
    }
    const messages = await listMessagesForChat(chatId);
    set({ activeChatId: chatId, messages, view: 'chat', sidebarOpen: false });
  },

  renameChat: async (chatId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const chat = get().chats.find((c) => c.id === chatId);
    if (!chat) return;
    const updated: ChatRecord = { ...chat, title: trimmed };
    await saveChat(updated);
    set((s) => ({
      chats: s.chats.map((c) => (c.id === chatId ? updated : c)),
    }));
  },

  deleteChat: async (chatId) => {
    if (get().isStreaming && get().activeChatId === chatId) {
      get().stopStreaming();
    }
    await deleteChatAndMessages(chatId);
    const remaining = get().chats.filter((c) => c.id !== chatId);
    let nextActive = get().activeChatId;
    let nextMessages = get().messages;

    if (nextActive === chatId) {
      nextActive = remaining[0]?.id ?? null;
      nextMessages = nextActive ? await listMessagesForChat(nextActive) : [];
    }

    set({
      chats: remaining,
      activeChatId: nextActive,
      messages: nextMessages,
    });
  },

  setActiveChatModel: async (providerId, modelId) => {
    const nextSettings = await saveSettings({ lastModel: { providerId, modelId } });
    set({ settings: nextSettings });

    const activeChat = get().chats.find((c) => c.id === get().activeChatId);
    if (!activeChat) return;

    const updated: ChatRecord = {
      ...activeChat,
      providerId,
      modelId,
    };
    await saveChat(updated);
    set((s) => ({
      chats: s.chats.map((c) => (c.id === updated.id ? updated : c)),
    }));
  },

  toggleActiveChatSource: async (source) => {
    let activeChat = get().chats.find((c) => c.id === get().activeChatId);
    if (!activeChat) {
      activeChat = await get().createNewChat();
    }

    const nextValue = !activeChat.toggles[source];

    if (source === 'web' && nextValue && get().keys.tavily.status !== 'valid') {
      get().showToast('Add a valid Tavily API key in Settings to enable Web search.', 'info');
      get().setView('settings', 'keys');
      return;
    }

    if (source === 'gmail' && nextValue && !get().gmailConnected) {
      get().showToast('Connect Gmail in Settings first to search your inbox.', 'info');
      get().setView('settings', 'gmail');
      return;
    }

    if (source === 'docs' && nextValue) {
      const readyDocs = get().documents.filter((d) => d.status === 'ready');
      if (readyDocs.length === 0) {
        get().showToast('Upload a document in Documents to ground answers in your files.', 'info');
      }
    }

    const updated: ChatRecord = {
      ...activeChat,
      toggles: { ...activeChat.toggles, [source]: nextValue },
    };
    await saveChat(updated);
    set((s) => ({
      chats: s.chats.map((c) => (c.id === updated.id ? updated : c)),
    }));
  },

  setActiveChatDocFilter: async (docIds) => {
    const activeChat = get().chats.find((c) => c.id === get().activeChatId);
    if (!activeChat) return;
    const updated: ChatRecord = { ...activeChat, docFilter: docIds };
    await saveChat(updated);
    set((s) => ({
      chats: s.chats.map((c) => (c.id === updated.id ? updated : c)),
    }));
  },

  stopStreaming: () => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    set({ isStreaming: false, streamingMessageId: null });
  },

  sendMessage: async (text) => {
    const trimmed = text.trim();
    if (!trimmed || get().isStreaming) return;

    if (get().vaultLocked) {
      get().showToast('Unlock your API key vault with your passphrase first.', 'error');
      return;
    }

    let chat = get().chats.find((c) => c.id === get().activeChatId);
    if (!chat) {
      chat = await get().createNewChat();
    }

    // Ensure selected provider is available, else pick an available provider
    const serverGeminiAvailable = get().serverGeminiAvailable;
    let { providerId, modelId } = chat;
    if (!isProviderAvailable(providerId, get().keys, serverGeminiAvailable)) {
      const fallback = pickDefaultModel(
        get().keys,
        get().modelsByProvider,
        serverGeminiAvailable,
        get().settings.lastModel
      );
      if (!fallback) {
        get().showToast('Add an API key in Settings before sending a message.', 'error');
        return;
      }
      providerId = fallback.providerId;
      modelId = fallback.modelId;
    }

    let apiKey: string | null = null;
    const usingServerGeminiOnly =
      providerId === 'gemini' && serverGeminiAvailable && get().keys.gemini.status === 'not_set';
    if (usingServerGeminiOnly) {
      apiKey = '';
    } else {
      try {
        apiKey = await getRawApiKey(providerId);
      } catch {
        set({ vaultLocked: true });
        return;
      }
      if (!apiKey && !(providerId === 'gemini' && serverGeminiAvailable)) {
        get().showToast('API key missing for selected provider. Check Settings.', 'error');
        return;
      }
      apiKey = apiKey || '';
    }

    const isFirstUserMsg = get().messages.filter((m) => m.role === 'user').length === 0;
    const autoTitle =
      isFirstUserMsg && (chat.title === 'New chat' || !chat.title.trim())
        ? trimmed.replace(/\s+/g, ' ').slice(0, 56) + (trimmed.length > 56 ? '…' : '')
        : chat.title;

    const now = Date.now();
    const userMsg: MessageRecord = {
      id: generateId(),
      chatId: chat.id,
      role: 'user',
      content: [{ type: 'text', text: trimmed }],
      createdAt: now,
    };

    const assistantMsgId = generateId();
    const assistantMsg: MessageRecord = {
      id: assistantMsgId,
      chatId: chat.id,
      role: 'assistant',
      content: [{ type: 'text', text: '' }],
      modelId,
      providerId,
      toolSteps: [],
      citations: [],
      createdAt: now + 1,
    };

    const updatedChat: ChatRecord = {
      ...chat,
      title: autoTitle,
      providerId,
      modelId,
      updatedAt: now,
      gmailNoticeShown: chat.gmailNoticeShown || chat.toggles.gmail,
    };

    const priorMessages = get().messages;
    const historyForModel = buildNeutralHistory([...priorMessages, userMsg]);

    await Promise.all([saveChat(updatedChat), saveMessage(userMsg), saveMessage(assistantMsg)]);

    set((s) => ({
      chats: [updatedChat, ...s.chats.filter((c) => c.id !== updatedChat.id)],
      messages: [...priorMessages, userMsg, assistantMsg],
      isStreaming: true,
      streamingMessageId: assistantMsgId,
    }));

    const providerModels = get().modelsByProvider[providerId] || FALLBACK_MODELS[providerId];
    const modelInfo = providerModels.find((m) => m.id === modelId);
    const supportsTools = modelInfo ? modelInfo.supportsTools : true;

    const resolvedEmbeddingProvider = resolveEmbeddingProvider(
      get().keys,
      serverGeminiAvailable,
      get().settings.embeddingProvider
    );

    const effectiveToggles = {
      web: updatedChat.toggles.web && get().keys.tavily.status === 'valid',
      docs:
        updatedChat.toggles.docs &&
        get().documents.some((d) => d.status === 'ready') &&
        Boolean(resolvedEmbeddingProvider),
      gmail: updatedChat.toggles.gmail && get().gmailConnected,
    };

    const controller = new AbortController();
    activeAbortController = controller;

    const patchAssistant = (patch: Partial<MessageRecord>) => {
      set((s) => ({
        messages: s.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, ...patch } : m
        ),
      }));
    };

    try {
      const result = await runAgentLoop({
        providerId,
        modelId,
        apiKey,
        history: historyForModel,
        toggles: effectiveToggles,
        supportsTools,
        embeddingProvider: resolvedEmbeddingProvider,
        serverGeminiAvailable,
        docFilter: updatedChat.docFilter,
        signal: controller.signal,
        onTextUpdate: (fullText) => {
          patchAssistant({ content: [{ type: 'text', text: fullText }] });
        },
        onToolStepsUpdate: (toolSteps) => {
          patchAssistant({ toolSteps });
        },
        onCitationsUpdate: (citations) => {
          patchAssistant({ citations });
        },
        onUsageUpdate: (usage) => {
          patchAssistant({ usage });
        },
        onGmailExpired: () => {
          set({ gmailConnected: false, gmailEmail: null });
          get().showToast('Gmail session expired. Reconnect in Settings → Gmail.', 'info');
        },
      });

      const finalAssistant: MessageRecord = {
        ...assistantMsg,
        content: [{ type: 'text', text: result.text }],
        toolSteps: result.toolSteps,
        citations: result.citations,
        usage: result.usage,
        error: result.error,
      };

      const finalUser: MessageRecord =
        result.toolsUsed.length > 0
          ? { ...userMsg, toolsUsed: result.toolsUsed }
          : userMsg;

      await Promise.all([
        saveMessage(finalAssistant),
        result.toolsUsed.length > 0 ? saveMessage(finalUser) : Promise.resolve(),
      ]);

      set((s) => ({
        messages: s.messages.map((m) =>
          m.id === assistantMsgId
            ? finalAssistant
            : m.id === userMsg.id
            ? finalUser
            : m
        ),
        isStreaming: false,
        streamingMessageId: null,
      }));
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      set({ isStreaming: false, streamingMessageId: null });
    }
  },

  regenerateLastResponse: async () => {
    const { messages, isStreaming } = get();
    if (isStreaming || messages.length === 0) return;

    const last = messages[messages.length - 1];
    let lastUserMsg: MessageRecord | undefined;

    if (last.role === 'assistant') {
      await deleteMessage(last.id);
      const remaining = messages.slice(0, -1);
      lastUserMsg = [...remaining].reverse().find((m) => m.role === 'user');
      if (!lastUserMsg) {
        set({ messages: remaining });
        return;
      }
      await deleteMessage(lastUserMsg.id);
      const beforeUser = remaining.filter((m) => m.id !== lastUserMsg!.id);
      set({ messages: beforeUser });
    } else if (last.role === 'user') {
      lastUserMsg = last;
      await deleteMessage(lastUserMsg.id);
      set({ messages: messages.slice(0, -1) });
    }

    if (lastUserMsg) {
      const text = lastUserMsg.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
      await get().sendMessage(text);
    }
  },

  editAndResendLastUserMessage: async (newText) => {
    const trimmed = newText.trim();
    if (!trimmed || get().isStreaming) return;

    const { messages } = get();
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx === -1) return;

    const toDelete = messages.slice(lastUserIdx);
    await Promise.all(toDelete.map((m) => deleteMessage(m.id)));
    set({ messages: messages.slice(0, lastUserIdx) });
    await get().sendMessage(trimmed);
  },

  uploadDocument: async (file) => {
    const serverGeminiAvailable = get().serverGeminiAvailable;
    const embProvider = resolveEmbeddingProvider(
      get().keys,
      serverGeminiAvailable,
      get().settings.embeddingProvider
    );
    if (!embProvider) {
      throw new Error(
        'Document indexing requires an OpenAI or Google Gemini API key. Add one in Settings.'
      );
    }

    const usingServerGeminiOnly =
      embProvider === 'gemini' && serverGeminiAvailable && get().keys.gemini.status === 'not_set';
    if (get().vaultLocked && !usingServerGeminiOnly) {
      throw new Error('Unlock your API key vault first.');
    }

    const apiKey = usingServerGeminiOnly ? '' : await getRawApiKey(embProvider);
    if (!apiKey && !(embProvider === 'gemini' && serverGeminiAvailable)) {
      throw new Error(`No API key available for ${embProvider}.`);
    }

    await indexUploadedDocument({
      file,
      embeddingProvider: embProvider,
      apiKey: apiKey || '',
      onUpdate: (doc) => {
        set((s) => {
          const exists = s.documents.some((d) => d.id === doc.id);
          return {
            documents: exists
              ? s.documents.map((d) => (d.id === doc.id ? doc : d))
              : [doc, ...s.documents],
          };
        });
      },
    });

    get().showToast(`“${file.name}” indexed and ready for search.`, 'success');
  },

  removeDocument: async (docId) => {
    await deleteDocumentAndChunks(docId);
    set((s) => ({
      documents: s.documents.filter((d) => d.id !== docId),
    }));
    get().showToast('Document and local vectors deleted.', 'info');
  },

  setEmbeddingProvider: async (provider) => {
    const next = await saveSettings({ embeddingProvider: provider });
    set({ settings: next });
  },

  connectGmail: async (email, appPassword) => {
    set({ gmailConnecting: true, gmailError: null, gmailHint: null });
    const res = await connectGmailImap(email, appPassword);
    if (!res.ok) {
      set({
        gmailConnecting: false,
        gmailConnected: false,
        gmailError: res.error || 'Gmail Diagnostic: Failed to connect.',
        gmailHint: res.hint || null,
      });
      return false;
    }

    set({
      gmailConnected: true,
      gmailEmail: res.email || email.trim(),
      gmailMailbox: res.mailbox || 'INBOX',
      gmailTotalMessages: res.totalMessages ?? null,
      gmailConnecting: false,
      gmailError: null,
      gmailHint: null,
    });
    get().showToast(
      `Connected Gmail (${res.email || email.trim()}) in read-only IMAP mode.`,
      'success'
    );
    return true;
  },

  disconnectGmail: async () => {
    clearGmailSession();

    // Turn off gmail toggle across chats cleanly
    const updatedChats = get().chats.map((c) =>
      c.toggles.gmail ? { ...c, toggles: { ...c.toggles, gmail: false } } : c
    );
    await Promise.all(
      updatedChats
        .filter((c, i) => c !== get().chats[i])
        .map((c) => saveChat(c))
    );

    set({
      gmailConnected: false,
      gmailEmail: null,
      gmailMailbox: null,
      gmailTotalMessages: null,
      gmailError: null,
      gmailHint: null,
      chats: updatedChats,
    });
    get().showToast('Gmail disconnected and cached email data cleared.', 'info');
  },

  exportBackup: async (includeKeys) => {
    if (includeKeys && get().vaultLocked) {
      throw new Error('Unlock your passphrase vault before exporting keys.');
    }
    const payload = await exportAllData(includeKeys);
    triggerJsonDownload(payload);
    get().showToast(
      includeKeys
        ? 'Backup exported (including API keys — store safely).'
        : 'Backup exported (API keys excluded).',
      'success'
    );
  },

  importBackup: async (jsonText) => {
    const summary = await importAllData(jsonText);
    await get().initApp();
    get().showToast(
      `Imported ${summary.chatsImported} chats and ${summary.messagesImported} messages.`,
      'success'
    );
    return summary;
  },

  wipeAllData: async () => {
    clearGmailSession();
    await deleteAllLocalData();
    set({
      settings: { ...DEFAULT_SETTINGS },
      vaultLocked: false,
      keys: { ...EMPTY_KEYS },
      chats: [],
      activeChatId: null,
      messages: [],
      documents: [],
      gmailConnected: false,
      gmailEmail: null,
      gmailMailbox: null,
      gmailTotalMessages: null,
      gmailError: null,
      gmailHint: null,
      view: 'chat',
    });
    applyThemeToDom('system');
    get().showToast('All local chats, documents, and keys deleted.', 'info');
  },
}));
