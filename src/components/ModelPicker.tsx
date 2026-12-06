import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, KeyRound, RefreshCw, Wrench } from 'lucide-react';
import { LLM_PROVIDER_IDS, PROVIDER_META } from '../providers';
import { isProviderAvailable, useAppStore } from '../state/useAppStore';
import type { LLMProviderId } from '../types';
import { ProviderIcon } from './ProviderIcon';

interface ModelPickerProps {
  openOverride?: boolean;
  onCloseOverride?: () => void;
}

export function ModelPicker({ openOverride, onCloseOverride }: ModelPickerProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = openOverride ?? internalOpen;
  const setOpen = (v: boolean) => {
    setInternalOpen(v);
    if (!v) onCloseOverride?.();
  };

  const ref = useRef<HTMLDivElement>(null);

  const keys = useAppStore((s) => s.keys);
  const serverGeminiAvailable = useAppStore((s) => s.serverGeminiAvailable);
  const modelsByProvider = useAppStore((s) => s.modelsByProvider);
  const loadingModels = useAppStore((s) => s.loadingModels);
  const chats = useAppStore((s) => s.chats);
  const activeChatId = useAppStore((s) => s.activeChatId);
  const settings = useAppStore((s) => s.settings);
  const setActiveChatModel = useAppStore((s) => s.setActiveChatModel);
  const refreshAllValidModels = useAppStore((s) => s.refreshAllValidModels);
  const setView = useAppStore((s) => s.setView);

  const validProviders = LLM_PROVIDER_IDS.filter((p) =>
    isProviderAvailable(p, keys, serverGeminiAvailable)
  );
  const activeChat = chats.find((c) => c.id === activeChatId);

  const currentProviderId: LLMProviderId | null =
    activeChat && isProviderAvailable(activeChat.providerId, keys, serverGeminiAvailable)
      ? activeChat.providerId
      : settings.lastModel &&
        isProviderAvailable(settings.lastModel.providerId, keys, serverGeminiAvailable)
      ? settings.lastModel.providerId
      : validProviders[0] ?? null;

  const currentModelId =
    activeChat && currentProviderId === activeChat.providerId
      ? activeChat.modelId
      : settings.lastModel && currentProviderId === settings.lastModel.providerId
      ? settings.lastModel.modelId
      : currentProviderId
      ? modelsByProvider[currentProviderId]?.[0]?.id ?? ''
      : '';

  const currentModelInfo = currentProviderId
    ? modelsByProvider[currentProviderId]?.find((m) => m.id === currentModelId)
    : undefined;

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = async (providerId: LLMProviderId, modelId: string) => {
    await setActiveChatModel(providerId, modelId);
    setOpen(false);
  };

  const isRefreshing = Object.values(loadingModels).some(Boolean);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex h-10 max-w-[240px] sm:max-w-[320px] items-center gap-2 rounded-xl border border-[#E2E4F0] bg-white px-3 text-sm font-medium text-slate-900 transition-colors hover:border-[#C7CBE0] hover:bg-[#FAFBFD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4338CA] dark:border-[#262A3E] dark:bg-[#141724] dark:text-slate-100 dark:hover:border-[#39405E]"
      >
        {currentProviderId ? (
          <>
            <ProviderIcon
              providerId={currentProviderId}
              size={16}
              className="shrink-0 text-[#4338CA] dark:text-indigo-400"
            />
            <span className="truncate">
              {currentModelInfo?.name || currentModelId}
            </span>
            <span className="hidden sm:inline-flex shrink-0 items-center text-xs font-medium text-emerald-700 dark:text-emerald-400">
              · Connected
            </span>
          </>
        ) : (
          <>
            <KeyRound className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate text-slate-600 dark:text-slate-300">
              Add an API key
            </span>
          </>
        )}
        <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 z-50 mt-2 w-[290px] sm:w-[320px] overflow-hidden rounded-xl border border-[#E2E4F0] bg-white shadow-lg dark:border-[#262A3E] dark:bg-[#141724]"
        >
          {validProviders.length === 0 ? (
            <div className="p-4">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No providers connected yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Add at least one API key (Anthropic, OpenAI, Google Gemini, or xAI) to choose a model.
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setView('settings', 'keys');
                }}
                className="mt-3 w-full rounded-lg bg-[#4338CA] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3]"
              >
                Add API keys in Settings
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-[#ECEEF6] px-3 py-2 dark:border-[#222638]">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Switch model mid-chat
                </span>
                <button
                  type="button"
                  onClick={() => void refreshAllValidModels()}
                  disabled={isRefreshing}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#4338CA] hover:underline disabled:opacity-50 dark:text-indigo-400"
                >
                  <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
              <div className="max-h-[340px] overflow-y-auto p-1.5">
                {validProviders.map((pid) => {
                  const list = modelsByProvider[pid] || [];
                  return (
                    <div key={pid} className="mb-2 last:mb-0">
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <ProviderIcon providerId={pid} size={13} />
                        <span>{PROVIDER_META[pid].name}</span>
                      </div>
                      <div className="space-y-0.5">
                        {list.map((model) => {
                          const selected =
                            pid === currentProviderId && model.id === currentModelId;
                          return (
                            <button
                              key={`${pid}-${model.id}`}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => void handleSelect(pid, model.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                                selected
                                  ? 'bg-[#EAEBFA] font-medium text-[#3129B8] dark:bg-[#222644] dark:text-indigo-300'
                                  : 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#1D2133]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate">{model.name}</div>
                                {model.name !== model.id && (
                                  <div className="truncate font-mono text-[11px] text-slate-400 dark:text-slate-500">
                                    {model.id}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {!model.supportsTools && (
                                  <span
                                    title="This model does not support tool calling"
                                    className="inline-flex items-center text-[11px] text-amber-600 dark:text-amber-400"
                                  >
                                    <Wrench className="h-3 w-3 opacity-60" />
                                  </span>
                                )}
                                {selected && <Check className="h-4 w-4 text-[#4338CA] dark:text-indigo-400" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-[#ECEEF6] p-2 dark:border-[#222638]">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setView('settings', 'keys');
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1D2133]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Manage API keys
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
