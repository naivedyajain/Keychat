import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Globe,
  KeyRound,
  Mail,
  Paperclip,
  Pencil,
  RefreshCw,
  Shield,
  Square,
  X,
} from 'lucide-react';
import { FALLBACK_MODELS, LLM_PROVIDER_IDS, PROVIDER_META } from '../providers';
import { isProviderAvailable, useAppStore } from '../state/useAppStore';
import type { MessageRecord } from '../types';
import { errorHeadline, getErrorMessage } from '../utils/errors';
import { formatNumber, formatTimeShort } from '../utils/tokens';
import { CitationList } from './CitationChip';
import { MarkdownRenderer } from './MarkdownRenderer';
import { KeyChatLogoMark, ProviderIcon } from './ProviderIcon';
import { ToolStep } from './ToolStep';
import { VaultUnlockBanner } from './VaultUnlockBanner';

interface ChatWindowProps {
  onOpenModelPicker: () => void;
}

export function ChatWindow({ onOpenModelPicker }: ChatWindowProps) {
  const keys = useAppStore((s) => s.keys);
  const serverGeminiAvailable = useAppStore((s) => s.serverGeminiAvailable);
  const settings = useAppStore((s) => s.settings);
  const vaultLocked = useAppStore((s) => s.vaultLocked);
  const chats = useAppStore((s) => s.chats);
  const activeChatId = useAppStore((s) => s.activeChatId);
  const messages = useAppStore((s) => s.messages);
  const isStreaming = useAppStore((s) => s.isStreaming);
  const streamingMessageId = useAppStore((s) => s.streamingMessageId);
  const modelsByProvider = useAppStore((s) => s.modelsByProvider);
  const documents = useAppStore((s) => s.documents);
  const gmailConnected = useAppStore((s) => s.gmailConnected);

  const sendMessage = useAppStore((s) => s.sendMessage);
  const stopStreaming = useAppStore((s) => s.stopStreaming);
  const regenerateLastResponse = useAppStore((s) => s.regenerateLastResponse);
  const editAndResendLastUserMessage = useAppStore((s) => s.editAndResendLastUserMessage);
  const toggleActiveChatSource = useAppStore((s) => s.toggleActiveChatSource);
  const setActiveChatDocFilter = useAppStore((s) => s.setActiveChatDocFilter);
  const uploadDocument = useAppStore((s) => s.uploadDocument);
  const dismissFirstRun = useAppStore((s) => s.dismissFirstRun);
  const setView = useAppStore((s) => s.setView);
  const showToast = useAppStore((s) => s.showToast);

  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingLastUser, setEditingLastUser] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [docFilterOpen, setDocFilterOpen] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docFilterRef = useRef<HTMLDivElement>(null);

  const activeChat = chats.find((c) => c.id === activeChatId);
  const hasAnyValidLLMKey = LLM_PROVIDER_IDS.some((p) =>
    isProviderAvailable(p, keys, serverGeminiAvailable)
  );
  const readyDocs = documents.filter((d) => d.status === 'ready');

  const activeProviderId =
    activeChat && isProviderAvailable(activeChat.providerId, keys, serverGeminiAvailable)
      ? activeChat.providerId
      : settings.lastModel &&
        isProviderAvailable(settings.lastModel.providerId, keys, serverGeminiAvailable)
      ? settings.lastModel.providerId
      : LLM_PROVIDER_IDS.find((p) => isProviderAvailable(p, keys, serverGeminiAvailable)) ?? null;

  const activeModelId =
    activeChat && activeProviderId === activeChat.providerId
      ? activeChat.modelId
      : settings.lastModel && activeProviderId === settings.lastModel.providerId
      ? settings.lastModel.modelId
      : activeProviderId
      ? (modelsByProvider[activeProviderId] || FALLBACK_MODELS[activeProviderId])[0]?.id ?? ''
      : '';

  const activeModelInfo = activeProviderId
    ? (modelsByProvider[activeProviderId] || FALLBACK_MODELS[activeProviderId]).find(
        (m) => m.id === activeModelId
      )
    : undefined;

  const supportsTools = activeModelInfo ? activeModelInfo.supportsTools : true;
  const toggles = activeChat?.toggles ?? { web: false, docs: false, gmail: false };
  const docFilter = activeChat?.docFilter ?? [];

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    if (!docFilterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (docFilterRef.current && !docFilterRef.current.contains(e.target as Node)) {
        setDocFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [docFilterOpen]);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isStreaming || !hasAnyValidLLMKey || vaultLocked) return;
    setInput('');
    await sendMessage(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleCopyMessage = async (msg: MessageRecord) => {
    const text = msg.content
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleQuickAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadDocument(file);
      if (!toggles.docs) {
        await toggleActiveChatSource('docs');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to upload document.'), 'error');
    }
  };

  let lastUserMsgId: string | null = null;
  let lastAssistantMsgId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!lastUserMsgId && messages[i].role === 'user') lastUserMsgId = messages[i].id;
    if (!lastAssistantMsgId && messages[i].role === 'assistant')
      lastAssistantMsgId = messages[i].id;
    if (lastUserMsgId && lastAssistantMsgId) break;
  }

  const toggleDocInFilter = (docId: string) => {
    const exists = docFilter.includes(docId);
    const next = exists ? docFilter.filter((id) => id !== docId) : [...docFilter, docId];
    void setActiveChatDocFilter(next);
  };

  const showGmailFirstNotice =
    toggles.gmail && gmailConnected && !activeChat?.gmailNoticeShown;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white dark:bg-[#0B0D14]">
      {/* Scrollable message area */}
      <div className="flex-1 overflow-y-auto px-3 py-5 sm:px-6">
        <div className="mx-auto max-w-3xl">
          {/* One-time first-run notice */}
          {!settings.firstRunDismissed && (
            <div className="mb-5 flex items-start gap-3 rounded-2xl border border-[#DCE0F5] bg-[#F5F6FC] p-4 text-xs text-slate-700 dark:border-[#252A42] dark:bg-[#131624] dark:text-slate-300">
              <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#4338CA] dark:text-indigo-400" />
              <div className="min-w-0 flex-1 leading-relaxed">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Private & browser-only.
                </span>{' '}
                Your API keys, chats, and document indexes stay locally in this browser—there is no
                KeyChat backend. Requests go directly to the providers you enable, and you pay those
                providers directly.
              </div>
              <button
                type="button"
                onClick={() => void dismissFirstRun()}
                aria-label="Dismiss notice"
                className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-white/70 hover:text-slate-700 dark:hover:bg-[#1F2438] dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <VaultUnlockBanner />

          {/* Empty state */}
          {messages.length === 0 ? (
            <div className="flex min-h-[52vh] flex-col items-center justify-center py-8 text-center">
              <KeyChatLogoMark size={44} />
              <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-slate-900 text-balance dark:text-white">
                {hasAnyValidLLMKey
                  ? 'Ask anything with your own keys'
                  : 'Connect an API key to get started'}
              </h1>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                {hasAnyValidLLMKey
                  ? 'Switch between Anthropic, OpenAI, Google Gemini, and xAI Grok mid-chat—or ground answers in your local documents, live web search, and Gmail.'
                  : 'KeyChat runs 100% in your browser. Add a key from Anthropic, OpenAI, Google Gemini, or xAI Grok in Settings to start chatting.'}
              </p>

              {!hasAnyValidLLMKey ? (
                <button
                  type="button"
                  onClick={() => setView('settings', 'keys')}
                  className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#4338CA] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#3730A3]"
                >
                  <KeyRound className="h-4 w-4" />
                  Add API keys in Settings
                </button>
              ) : (
                <div className="mt-7 grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    'Summarize the key differences between HTTP/2 and HTTP/3 in a concise table.',
                    'Help me draft a polite follow-up email after a product interview.',
                    'Explain cosine similarity and how local vector search works.',
                    'Plan a relaxed 3-day itinerary for Kyoto in mid-November.',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => {
                        setInput(prompt);
                        textareaRef.current?.focus();
                      }}
                      className="rounded-xl border border-[#E4E6F0] bg-[#FAFBFD] p-3.5 text-left text-xs leading-relaxed text-slate-700 transition-colors hover:border-[#C7CBE0] hover:bg-[#F3F4FB] dark:border-[#24283B] dark:bg-[#131622] dark:text-slate-300 dark:hover:border-[#39405E]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg) => {
                const text = msg.content
                  .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
                  .map((b) => b.text)
                  .join('\n');

                if (msg.role === 'user') {
                  const isLastUser = msg.id === lastUserMsgId;
                  return (
                    <div key={msg.id} className="flex flex-col items-end">
                      {isLastUser && editingLastUser ? (
                        <div className="w-full max-w-[85%] rounded-2xl border border-[#4338CA] bg-white p-3 dark:bg-[#141724]">
                          <textarea
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            rows={3}
                            className="w-full resize-none bg-transparent text-sm text-slate-900 focus:outline-none dark:text-slate-100"
                          />
                          <div className="mt-2 flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingLastUser(false)}
                              className="rounded-lg border border-[#E2E4F0] px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#262A3E] dark:text-slate-300 dark:hover:bg-[#1D2133]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLastUser(false);
                                void editAndResendLastUserMessage(editDraft);
                              }}
                              className="rounded-lg bg-[#4338CA] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3730A3]"
                            >
                              Save & resend
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="group relative max-w-[88%] sm:max-w-[78%]">
                          <div className="rounded-2xl border border-[#E4E6F0] bg-[#F5F6FC] px-4 py-3 text-[15px] leading-relaxed text-slate-900 dark:border-[#24283B] dark:bg-[#161927] dark:text-slate-100">
                            <div className="whitespace-pre-wrap break-words">{text}</div>
                            {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                              <div className="mt-2 flex items-center justify-end gap-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {msg.toolsUsed.includes('gmail') && (
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="h-3 w-3" /> Used Gmail
                                  </span>
                                )}
                                {msg.toolsUsed.includes('web') && (
                                  <span className="inline-flex items-center gap-1">
                                    <Globe className="h-3 w-3" /> Used Web
                                  </span>
                                )}
                                {msg.toolsUsed.includes('docs') && (
                                  <span className="inline-flex items-center gap-1">
                                    <FileText className="h-3 w-3" /> Used Documents
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="mt-1 flex items-center justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg)}
                              aria-label="Copy message"
                              title="Copy"
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#1B1F30] dark:hover:text-slate-200"
                            >
                              {copiedId === msg.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {isLastUser && !isStreaming && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditDraft(text);
                                  setEditingLastUser(true);
                                }}
                                aria-label="Edit and resend last message"
                                title="Edit & resend"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-[#1B1F30] dark:hover:text-slate-200"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }

                // Assistant message
                const isThisStreaming = isStreaming && streamingMessageId === msg.id;
                const isLastAssistant = msg.id === lastAssistantMsgId;
                const msgProvider = msg.providerId || activeProviderId || 'anthropic';
                const modelLabel =
                  (modelsByProvider[msgProvider] || FALLBACK_MODELS[msgProvider]).find(
                    (m) => m.id === msg.modelId
                  )?.name ||
                  msg.modelId ||
                  PROVIDER_META[msgProvider].name;

                return (
                  <div key={msg.id} className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAEBFA] text-[#4338CA] dark:bg-[#1F233F] dark:text-indigo-300">
                      <ProviderIcon providerId={msgProvider} size={16} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {modelLabel}
                        </span>
                        <span className="tabular-nums text-slate-400 dark:text-slate-500">
                          {formatTimeShort(msg.createdAt)}
                        </span>
                      </div>

                      {/* Tool activity steps */}
                      {msg.toolSteps && msg.toolSteps.length > 0 && (
                        <div className="mb-3 space-y-1.5">
                          {msg.toolSteps.map((step) => (
                            <ToolStep key={step.id} step={step} />
                          ))}
                        </div>
                      )}

                      {/* Assistant markdown content */}
                      {text ? (
                        <MarkdownRenderer content={text} />
                      ) : isThisStreaming ? (
                        <div className="flex items-center gap-1.5 py-2 text-xs text-slate-400">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#4338CA] [animation-delay:-0.2s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#4338CA] [animation-delay:-0.1s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#4338CA]" />
                        </div>
                      ) : null}

                      {/* Citations */}
                      {msg.citations && msg.citations.length > 0 && (
                        <CitationList citations={msg.citations} />
                      )}

                      {/* Error banner */}
                      {msg.error && (
                        <div className="mt-3 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-xs dark:border-red-500/40 dark:bg-red-950/30">
                          <div className="flex items-start gap-2.5">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-red-900 dark:text-red-200">
                                {errorHeadline(msg.error.code)}
                              </div>
                              <p className="mt-1 leading-relaxed text-red-800/90 dark:text-red-200/80">
                                {msg.error.message}
                              </p>
                              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void regenerateLastResponse()}
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Retry
                                </button>
                                <button
                                  type="button"
                                  onClick={onOpenModelPicker}
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 text-xs font-medium text-red-800 hover:bg-red-50 dark:border-red-500/40 dark:bg-[#141724] dark:text-red-200 dark:hover:bg-red-950/40"
                                >
                                  Switch model
                                </button>
                                {msg.error.code === 'INVALID_KEY' && (
                                  <button
                                    type="button"
                                    onClick={() => setView('settings', 'keys')}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-red-700 hover:underline dark:text-red-300"
                                  >
                                    Check API key
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Message footer actions + metadata */}
                      {!isThisStreaming && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
                          <div className="flex items-center gap-1">
                            {text && (
                              <button
                                type="button"
                                onClick={() => void handleCopyMessage(msg)}
                                aria-label="Copy response"
                                title="Copy response"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1B1F30] dark:hover:text-slate-100"
                              >
                                {copiedId === msg.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            {isLastAssistant && (
                              <button
                                type="button"
                                onClick={() => void regenerateLastResponse()}
                                aria-label="Regenerate response"
                                title="Regenerate"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1B1F30] dark:hover:text-slate-100"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                            <span>{msg.modelId}</span>
                            {msg.usage && (msg.usage.in > 0 || msg.usage.out > 0) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {formatNumber(msg.usage.in)} in / {formatNumber(msg.usage.out)}{' '}
                                  out tokens
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Composer Dock */}
      <div className="shrink-0 bg-white px-3 pt-2 pb-3 sm:px-6 sm:pb-4 dark:bg-[#0B0D14]">
        <div className="mx-auto max-w-3xl">
          {/* First-time Gmail notice in chat */}
          {showGmailFirstNotice && (
            <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-indigo-200 bg-[#F3F4FE] px-3 py-2 text-xs text-slate-700 dark:border-indigo-500/30 dark:bg-[#181C33] dark:text-slate-300">
              <Mail className="h-3.5 w-3.5 shrink-0 text-[#4338CA] dark:text-indigo-400" />
              <span>
                The assistant can read your email. Content is sent to the model provider you
                selected.
              </span>
            </div>
          )}

          {/* Grounding tool toggles */}
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!supportsTools}
              title={
                !supportsTools
                  ? 'Selected model does not support tool calling'
                  : keys.tavily.status === 'valid'
                  ? 'Toggle live web search via Tavily'
                  : 'Requires a Tavily API key in Settings'
              }
              onClick={() => void toggleActiveChatSource('web')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                toggles.web && supportsTools
                  ? 'border-[#4338CA] bg-[#EAEBFA] text-[#3129B8] dark:border-indigo-400 dark:bg-[#222644] dark:text-indigo-200'
                  : 'border-[#E2E4F0] bg-white text-slate-700 hover:border-[#C7CBE0] hover:bg-[#FAFBFD] dark:border-[#262A3E] dark:bg-[#141724] dark:text-slate-300 dark:hover:border-[#39405E]'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Web</span>
            </button>

            <div className="relative flex items-center" ref={docFilterRef}>
              <button
                type="button"
                disabled={!supportsTools}
                title={
                  !supportsTools
                    ? 'Selected model does not support tool calling'
                    : readyDocs.length > 0
                    ? `Search ${readyDocs.length} local document(s)`
                    : 'Upload PDF, DOCX, TXT, or MD in Documents first'
                }
                onClick={() => void toggleActiveChatSource('docs')}
                className={`inline-flex h-9 items-center gap-1.5 border px-3.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                  toggles.docs && supportsTools && readyDocs.length > 0
                    ? 'rounded-l-full border-r-0 border-[#4338CA] bg-[#EAEBFA] text-[#3129B8] dark:border-indigo-400 dark:bg-[#222644] dark:text-indigo-200'
                    : toggles.docs && supportsTools
                    ? 'rounded-full border-[#4338CA] bg-[#EAEBFA] text-[#3129B8] dark:border-indigo-400 dark:bg-[#222644] dark:text-indigo-200'
                    : 'rounded-full border-[#E2E4F0] bg-white text-slate-700 hover:border-[#C7CBE0] hover:bg-[#FAFBFD] dark:border-[#262A3E] dark:bg-[#141724] dark:text-slate-300 dark:hover:border-[#39405E]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>
                  Documents
                  {toggles.docs && readyDocs.length > 0 && docFilter.length > 0
                    ? ` (${docFilter.length})`
                    : ''}
                </span>
              </button>

              {toggles.docs && supportsTools && readyDocs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDocFilterOpen((v) => !v)}
                  aria-label="Filter which documents to search"
                  title="Choose specific documents"
                  className="inline-flex h-9 items-center rounded-r-full border border-[#4338CA] bg-[#EAEBFA] px-2 text-[#3129B8] hover:bg-[#DDDFF8] dark:border-indigo-400 dark:bg-[#222644] dark:text-indigo-200"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              )}

              {docFilterOpen && (
                <div className="absolute bottom-11 left-0 z-40 w-64 rounded-xl border border-[#E2E4F0] bg-white p-2 shadow-lg dark:border-[#262A3E] dark:bg-[#141724]">
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>Search scope</span>
                    {docFilter.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void setActiveChatDocFilter([])}
                        className="text-[#4338CA] hover:underline dark:text-indigo-400"
                      >
                        All docs
                      </button>
                    )}
                  </div>
                  <div className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
                    {readyDocs.map((doc) => {
                      const checked = docFilter.length === 0 || docFilter.includes(doc.id);
                      return (
                        <label
                          key={doc.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#1D2133]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              if (docFilter.length === 0) {
                                // switching from "all" to excluding this one
                                void setActiveChatDocFilter(
                                  readyDocs.filter((d) => d.id !== doc.id).map((d) => d.id)
                                );
                              } else {
                                toggleDocInFilter(doc.id);
                              }
                            }}
                            className="h-3.5 w-3.5 rounded accent-[#4338CA]"
                          />
                          <span className="truncate">{doc.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!supportsTools}
              title={
                !supportsTools
                  ? 'Selected model does not support tool calling'
                  : gmailConnected
                  ? 'Toggle read-only Gmail search'
                  : 'Connect Gmail in Settings first'
              }
              onClick={() => void toggleActiveChatSource('gmail')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                toggles.gmail && supportsTools && gmailConnected
                  ? 'border-[#4338CA] bg-[#EAEBFA] text-[#3129B8] dark:border-indigo-400 dark:bg-[#222644] dark:text-indigo-200'
                  : 'border-[#E2E4F0] bg-white text-slate-700 hover:border-[#C7CBE0] hover:bg-[#FAFBFD] dark:border-[#262A3E] dark:bg-[#141724] dark:text-slate-300 dark:hover:border-[#39405E]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Gmail</span>
            </button>

            {!supportsTools && (
              <span className="text-[11px] text-amber-600 dark:text-amber-400">
                Selected model does not support tools
              </span>
            )}
          </div>

          {/* Input box */}
          <div className="flex items-end gap-2 rounded-2xl border border-[#DCE0EE] bg-white p-2 shadow-xs transition-colors focus-within:border-[#4338CA] dark:border-[#262A3E] dark:bg-[#141724] dark:focus-within:border-indigo-400">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              onChange={(e) => void handleQuickAttach(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                if (
                  keys.openai.status === 'valid' ||
                  isProviderAvailable('gemini', keys, serverGeminiAvailable)
                ) {
                  fileInputRef.current?.click();
                } else {
                  setView('documents');
                }
              }}
              aria-label="Upload a document for local search"
              title="Upload document (PDF, DOCX, TXT, MD)"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1F2438] dark:hover:text-slate-100"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={!hasAnyValidLLMKey || vaultLocked}
              placeholder={
                vaultLocked
                  ? 'Unlock your API keys above to chat…'
                  : hasAnyValidLLMKey
                  ? 'Ask anything using your own key…'
                  : 'Add an API key in Settings to start chatting'
              }
              aria-label="Message input"
              className="max-h-[180px] min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                aria-label="Stop generating"
                title="Stop generating"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white transition-colors hover:bg-red-700"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!input.trim() || !hasAnyValidLLMKey || vaultLocked}
                aria-label="Send message"
                title="Send (Enter)"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4338CA] text-white transition-colors hover:bg-[#3730A3] disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-[#23273B] dark:disabled:text-slate-500"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-2 text-center text-[11px] text-slate-400 dark:text-slate-500">
            {activeProviderId ? (
              <>
                {activeProviderId === 'gemini' && keys.gemini.status !== 'valid'
                  ? 'Connected with Google Gemini · Conversations stay private on your device'
                  : `Connected with your ${PROVIDER_META[activeProviderId].name} API key · Conversations stay private on your device`}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setView('settings', 'keys')}
                className="text-[#4338CA] hover:underline dark:text-indigo-400"
              >
                Add an API key in Settings to start chatting
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
