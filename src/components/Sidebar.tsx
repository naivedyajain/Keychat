import { useEffect, useState } from 'react';
import {
  Check,
  FileText,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { LLM_PROVIDER_IDS } from '../providers';
import { isProviderAvailable, useAppStore } from '../state/useAppStore';
import type { ChatRecord } from '../types';
import { KeyChatLogoMark } from './ProviderIcon';

function groupChatsByRecency(chats: ChatRecord[]): Array<{ label: string; items: ChatRecord[] }> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const today: ChatRecord[] = [];
  const prev7: ChatRecord[] = [];
  const older: ChatRecord[] = [];

  for (const chat of chats) {
    if (chat.updatedAt >= startOfToday) {
      today.push(chat);
    } else if (chat.updatedAt >= sevenDaysAgo) {
      prev7.push(chat);
    } else {
      older.push(chat);
    }
  }

  const groups: Array<{ label: string; items: ChatRecord[] }> = [];
  if (today.length) groups.push({ label: 'Today', items: today });
  if (prev7.length) groups.push({ label: 'Previous 7 days', items: prev7 });
  if (older.length) groups.push({ label: 'Older', items: older });
  return groups;
}

export function Sidebar() {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const chats = useAppStore((s) => s.chats);
  const activeChatId = useAppStore((s) => s.activeChatId);
  const chatSearch = useAppStore((s) => s.chatSearch);
  const setChatSearch = useAppStore((s) => s.setChatSearch);
  const createNewChat = useAppStore((s) => s.createNewChat);
  const selectChat = useAppStore((s) => s.selectChat);
  const renameChat = useAppStore((s) => s.renameChat);
  const deleteChat = useAppStore((s) => s.deleteChat);
  const keys = useAppStore((s) => s.keys);
  const serverGeminiAvailable = useAppStore((s) => s.serverGeminiAvailable);
  const documents = useAppStore((s) => s.documents);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen, setSidebarOpen]);

  const query = chatSearch.trim().toLowerCase();
  const filteredChats = query
    ? chats.filter((c) => c.title.toLowerCase().includes(query))
    : chats;

  const grouped = groupChatsByRecency(filteredChats);
  const connectedLLMCount = LLM_PROVIDER_IDS.filter((p) =>
    isProviderAvailable(p, keys, serverGeminiAvailable)
  ).length;
  const readyDocCount = documents.filter((d) => d.status === 'ready').length;

  const startEdit = (chat: ChatRecord) => {
    setDeletingId(null);
    setEditingId(chat.id);
    setEditTitle(chat.title);
  };

  const commitEdit = async () => {
    if (editingId && editTitle.trim()) {
      await renameChat(editingId, editTitle);
    }
    setEditingId(null);
    setEditTitle('');
  };

  const content = (
    <div className="flex h-full w-[264px] flex-col border-r border-[#E4E6F0] bg-[#F5F6FC] dark:border-[#202436] dark:bg-[#11131D]">
      {/* Brand header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#E4E6F0]/80 px-4 dark:border-[#202436]">
        <button
          type="button"
          onClick={() => setView('chat')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4338CA]"
        >
          <KeyChatLogoMark size={30} />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            KeyChat
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 lg:hidden dark:text-slate-400 dark:hover:bg-[#1E2233]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* New chat + Search */}
      <div className="shrink-0 space-y-2.5 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={() => void createNewChat()}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#E0E2EF] bg-white px-3 text-sm font-medium text-slate-900 shadow-2xs transition-colors hover:border-[#C7CBE0] hover:bg-[#FAFBFD] dark:border-[#262B40] dark:bg-[#181B29] dark:text-slate-100 dark:hover:border-[#3A4160] dark:hover:bg-[#1D2133]"
        >
          <Plus className="h-4 w-4 text-[#4338CA] dark:text-indigo-400" />
          <span>New chat</span>
        </button>

        {chats.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
              placeholder="Search chats…"
              aria-label="Search chats by title"
              className="h-9 w-full rounded-xl border border-transparent bg-white/75 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#C7CBE0] focus:bg-white focus:outline-none dark:bg-[#161926] dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-[#3A4160]"
            />
          </div>
        )}
      </div>

      {/* Chat list */}
      <nav aria-label="Chat history" className="flex-1 overflow-y-auto px-2.5 py-2">
        {grouped.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
            {query ? 'No chats match your search.' : 'Your conversations stay local in this browser.'}
          </div>
        ) : (
          <div className="space-y-4">
            {grouped.map((group) => (
              <div key={group.label}>
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((chat) => {
                    const isActive = view === 'chat' && activeChatId === chat.id;
                    const isEditing = editingId === chat.id;
                    const isDeleting = deletingId === chat.id;

                    if (isEditing) {
                      return (
                        <form
                          key={chat.id}
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitEdit();
                          }}
                          className="flex items-center gap-1 rounded-xl bg-white px-2 py-1.5 ring-1 ring-[#4338CA] dark:bg-[#181B29]"
                        >
                          <input
                            autoFocus
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            aria-label="Rename chat"
                            className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 focus:outline-none dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            aria-label="Save chat title"
                            className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel rename"
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#23273B]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      );
                    }

                    if (isDeleting) {
                      return (
                        <div
                          key={chat.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50/80 px-2.5 py-2 text-xs dark:border-red-500/30 dark:bg-red-950/30"
                        >
                          <span className="truncate font-medium text-red-800 dark:text-red-200">
                            Delete chat?
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingId(null);
                                void deleteChat(chat.id);
                              }}
                              className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingId(null)}
                              className="rounded-md px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={chat.id}
                        className={`group flex items-center gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                          isActive
                            ? 'bg-[#E6E7FA] text-[#3129B8] dark:bg-[#212543] dark:text-indigo-200'
                            : 'text-slate-700 hover:bg-[#ECEEF8] dark:text-slate-300 dark:hover:bg-[#191D2C]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void selectChat(chat.id)}
                          onDoubleClick={() => startEdit(chat)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-medium"
                        >
                          <MessageSquare
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isActive
                                ? 'text-[#4338CA] dark:text-indigo-300'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          />
                          <span className="truncate">{chat.title}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => startEdit(chat)}
                            aria-label={`Rename ${chat.title}`}
                            title="Rename"
                            className="rounded p-1 text-slate-400 hover:bg-white/70 hover:text-slate-700 dark:hover:bg-[#272C44] dark:hover:text-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setDeletingId(chat.id);
                            }}
                            aria-label={`Delete ${chat.title}`}
                            title="Delete"
                            className="rounded p-1 text-slate-400 hover:bg-white/70 hover:text-red-600 dark:hover:bg-[#272C44] dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </nav>

      {/* Navigation links & local keys footer */}
      <div className="shrink-0 space-y-1.5 border-t border-[#E4E6F0] p-3 dark:border-[#202436]">
        <button
          type="button"
          onClick={() => setView('documents')}
          className={`flex h-10 w-full items-center justify-between rounded-xl px-3 text-sm font-medium transition-colors ${
            view === 'documents'
              ? 'bg-[#E6E7FA] text-[#3129B8] dark:bg-[#212543] dark:text-indigo-200'
              : 'text-slate-700 hover:bg-[#ECEEF8] dark:text-slate-300 dark:hover:bg-[#191D2C]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <FileText className="h-4 w-4" />
            Documents
          </span>
          {readyDocCount > 0 && (
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {readyDocCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setView('settings', 'keys')}
          className={`flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors ${
            view === 'settings'
              ? 'bg-[#E6E7FA] text-[#3129B8] dark:bg-[#212543] dark:text-indigo-200'
              : 'text-slate-700 hover:bg-[#ECEEF8] dark:text-slate-300 dark:hover:bg-[#191D2C]'
          }`}
        >
          <Settings className="h-4 w-4" />
          Settings
        </button>

        <button
          type="button"
          onClick={() => setView('settings', 'keys')}
          className={`mt-1 flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
            view === 'settings'
              ? 'border-[#C5C8F5] bg-[#EAEBFA] dark:border-indigo-500/40 dark:bg-[#1F233F]'
              : 'border-[#E0E2EF] bg-white hover:border-[#C7CBE0] dark:border-[#262B40] dark:bg-[#171A28] dark:hover:border-[#3A4160]'
          }`}
        >
          <ShieldCheck
            className={`h-4 w-4 shrink-0 ${
              connectedLLMCount > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {connectedLLMCount} of {LLM_PROVIDER_IDS.length} keys connected
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Stored locally on device
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden h-full shrink-0 lg:block">{content}</aside>

      {/* Mobile slide-over drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="relative z-10 h-full max-w-[85vw]">{content}</div>
        </div>
      )}
    </>
  );
}
