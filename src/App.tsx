import { useEffect, useState } from 'react';
import { Menu, Moon, Settings, Sun, X } from 'lucide-react';
import { ChatWindow } from './components/ChatWindow';
import { DocumentsPage } from './components/DocumentsPage';
import { ModelPicker } from './components/ModelPicker';
import { SettingsPage } from './components/SettingsPage';
import { Sidebar } from './components/Sidebar';
import { useAppStore } from './state/useAppStore';

export default function App() {
  const initialized = useAppStore((s) => s.initialized);
  const initApp = useAppStore((s) => s.initApp);
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const toggleThemeQuick = useAppStore((s) => s.toggleThemeQuick);
  const chats = useAppStore((s) => s.chats);
  const activeChatId = useAppStore((s) => s.activeChatId);
  const toast = useAppStore((s) => s.toast);
  const clearToast = useAppStore((s) => s.clearToast);

  const [modelPickerRequested, setModelPickerRequested] = useState(false);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  const activeChat = chats.find((c) => c.id === activeChatId);

  if (!initialized) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-white text-sm text-slate-500 dark:bg-[#0B0D14] dark:text-slate-400">
        Loading KeyChat…
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-white text-slate-900 dark:bg-[#0B0D14] dark:text-slate-100">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E4E6F0] bg-white px-3 sm:px-5 dark:border-[#202436] dark:bg-[#0B0D14]">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-[#191D2E]"
            >
              <Menu className="h-5 w-5" />
            </button>

            <ModelPicker
              openOverride={modelPickerRequested || undefined}
              onCloseOverride={() => setModelPickerRequested(false)}
            />

            {view === 'chat' && activeChat && activeChat.title !== 'New chat' && (
              <span className="hidden xl:inline-block max-w-[260px] truncate text-sm font-medium text-slate-500 dark:text-slate-400">
                {activeChat.title}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void toggleThemeQuick()}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#191D2E] dark:hover:text-white"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-[18px] w-[18px]" />
              ) : (
                <Moon className="h-[18px] w-[18px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setView(view === 'settings' ? 'chat' : 'settings', 'keys')}
              aria-label="Open Settings"
              title="Settings"
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                view === 'settings'
                  ? 'border border-[#C5C8F5] bg-[#EAEBFA] text-[#3129B8] dark:border-indigo-500/40 dark:bg-[#212543] dark:text-indigo-200'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#191D2E] dark:hover:text-white'
              }`}
            >
              <Settings className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* Active view */}
        {view === 'chat' && (
          <ChatWindow onOpenModelPicker={() => setModelPickerRequested(true)} />
        )}
        {view === 'documents' && <DocumentsPage />}
        {view === 'settings' && <SettingsPage />}
      </div>

      {/* Transient toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-[#E2E4F0] bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:border-[#303652] dark:bg-[#1D2236]"
        >
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={clearToast}
            aria-label="Dismiss notification"
            className="rounded p-0.5 text-slate-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
