import { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Monitor,
  Moon,
  Shield,
  Sun,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { sanitizeGmailAppPassword } from '../integrations/gmail';
import { LLM_PROVIDER_IDS } from '../providers';
import { useAppStore } from '../state/useAppStore';
import type { SettingsTab, ThemePreference } from '../types';
import { formatNumber } from '../utils/tokens';
import { KeyCard } from './KeyCard';
import { VaultUnlockBanner } from './VaultUnlockBanner';

export function SettingsPage() {
  const settingsTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const setView = useAppStore((s) => s.setView);
  const settings = useAppStore((s) => s.settings);
  const keys = useAppStore((s) => s.keys);
  const documents = useAppStore((s) => s.documents);
  const vaultLocked = useAppStore((s) => s.vaultLocked);

  const enablePassphrase = useAppStore((s) => s.enablePassphrase);
  const disablePassphrase = useAppStore((s) => s.disablePassphrase);
  const lockVault = useAppStore((s) => s.lockVault);

  const gmailConnected = useAppStore((s) => s.gmailConnected);
  const gmailEmail = useAppStore((s) => s.gmailEmail);
  const gmailMailbox = useAppStore((s) => s.gmailMailbox);
  const gmailTotalMessages = useAppStore((s) => s.gmailTotalMessages);
  const gmailConnecting = useAppStore((s) => s.gmailConnecting);
  const gmailError = useAppStore((s) => s.gmailError);
  const gmailHint = useAppStore((s) => s.gmailHint);
  const connectGmail = useAppStore((s) => s.connectGmail);
  const disconnectGmail = useAppStore((s) => s.disconnectGmail);

  const setTheme = useAppStore((s) => s.setTheme);
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);
  const wipeAllData = useAppStore((s) => s.wipeAllData);
  const showToast = useAppStore((s) => s.showToast);

  // Passphrase form state
  const [showPassphraseForm, setShowPassphraseForm] = useState(false);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [passphraseError, setPassphraseError] = useState<string | null>(null);
  const [passphraseBusy, setPassphraseBusy] = useState(false);

  // Gmail IMAP session form state (never persisted)
  const [imapEmail, setImapEmail] = useState(gmailEmail || '');
  const [imapAppPassword, setImapAppPassword] = useState('');
  const [revealImapPw, setRevealImapPw] = useState(false);

  // Data tab state
  const [includeKeysOnExport, setIncludeKeysOnExport] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const cleanedImapPwLength = sanitizeGmailAppPassword(imapAppPassword).length;
  const readyDocsCount = documents.filter((d) => d.status === 'ready').length;

  const handleTogglePassphrase = async () => {
    setPassphraseError(null);
    if (settings.passphraseEnabled) {
      if (vaultLocked) {
        setPassphraseError('Unlock your keys with your current passphrase first.');
        return;
      }
      setPassphraseBusy(true);
      try {
        await disablePassphrase();
      } catch (err) {
        setPassphraseError(err instanceof Error ? err.message : 'Failed to disable encryption.');
      } finally {
        setPassphraseBusy(false);
      }
    } else {
      setShowPassphraseForm((v) => !v);
    }
  };

  const handleEnablePassphraseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassphraseError(null);
    if (newPassphrase.length < 4) {
      setPassphraseError('Use at least 4 characters for your passphrase.');
      return;
    }
    if (newPassphrase !== confirmPassphrase) {
      setPassphraseError('Passphrases do not match.');
      return;
    }
    setPassphraseBusy(true);
    try {
      await enablePassphrase(newPassphrase);
      setNewPassphrase('');
      setConfirmPassphrase('');
      setShowPassphraseForm(false);
    } catch (err) {
      setPassphraseError(err instanceof Error ? err.message : 'Failed to encrypt keys.');
    } finally {
      setPassphraseBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      await importBackup(text);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import backup.');
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof KeyRound }> = [
    { id: 'keys', label: 'API Keys', icon: KeyRound },
    { id: 'gmail', label: 'Gmail', icon: Mail },
    { id: 'data', label: 'Data & Privacy', icon: Database },
  ];

  return (
    <div className="flex-1 overflow-y-auto bg-white px-4 py-6 sm:px-8 dark:bg-[#0B0D14]">
      <div className="mx-auto max-w-3xl pb-12">
        <button
          type="button"
          onClick={() => setView('chat')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4338CA] hover:underline dark:text-indigo-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to chat
        </button>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {settingsTab === 'keys'
                ? 'API keys & providers'
                : settingsTab === 'gmail'
                ? 'Gmail integration'
                : 'Data & privacy'}
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {settingsTab === 'keys'
                ? 'Bring your own API keys to chat directly with models from Anthropic, OpenAI, Google Gemini, and xAI Grok.'
                : settingsTab === 'gmail'
                ? 'Connect Gmail in strictly read-only mode so the assistant can search and summarize your emails.'
                : 'Manage theme, export or restore local backups, or erase all browser data.'}
            </p>
          </div>
        </div>

        {/* Segmented settings tabs */}
        <div className="mt-5 inline-flex items-center gap-1 rounded-xl border border-[#E2E4F0] bg-[#F5F6FC] p-1 dark:border-[#24283B] dark:bg-[#131622]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = settingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSettingsTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#1F2438] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="mt-5">
          <VaultUnlockBanner />
        </div>

        {/* ================= API KEYS TAB ================= */}
        {settingsTab === 'keys' && (
          <div className="mt-5 space-y-6">
            {/* Local privacy notice */}
            <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-500/30 dark:bg-emerald-950/25">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div className="text-xs leading-relaxed text-emerald-950 dark:text-emerald-100">
                <div className="font-semibold">Your keys stay private on this device</div>
                <p className="mt-0.5 text-emerald-900/80 dark:text-emerald-200/80">
                  Keys stay in this browser and are sent only to the provider. Clearing browser data
                  removes them.
                </p>
              </div>
            </div>

            {/* Optional passphrase protection */}
            <div className="rounded-2xl border border-[#E2E4F0] bg-[#FAFBFD] p-4 dark:border-[#24283B] dark:bg-[#131622]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#4338CA] dark:text-indigo-400" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Encrypt my keys with a passphrase
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Uses Web Crypto AES-GCM + PBKDF2. When enabled, you unlock once per browser
                      session.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {settings.passphraseEnabled && !vaultLocked && (
                    <button
                      type="button"
                      onClick={lockVault}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E4F0] bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#262A3E] dark:bg-[#1A1E2F] dark:text-slate-200"
                    >
                      <Lock className="h-3 w-3" />
                      Lock now
                    </button>
                  )}

                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.passphraseEnabled}
                    disabled={passphraseBusy}
                    onClick={() => void handleTogglePassphrase()}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4338CA] ${
                      settings.passphraseEnabled
                        ? 'bg-[#4338CA]'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        settings.passphraseEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {showPassphraseForm && !settings.passphraseEnabled && (
                <form
                  onSubmit={handleEnablePassphraseSubmit}
                  className="mt-4 space-y-2.5 border-t border-[#E2E4F0] pt-4 dark:border-[#24283B]"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="password"
                      value={newPassphrase}
                      onChange={(e) => setNewPassphrase(e.target.value)}
                      placeholder="New passphrase (min 4 chars)"
                      className="h-9 rounded-xl border border-[#E2E4F0] bg-white px-3 text-xs text-slate-900 focus:outline-2 focus:outline-[#4338CA] dark:border-[#262A3E] dark:bg-[#0E1019] dark:text-slate-100"
                    />
                    <input
                      type="password"
                      value={confirmPassphrase}
                      onChange={(e) => setConfirmPassphrase(e.target.value)}
                      placeholder="Confirm passphrase"
                      className="h-9 rounded-xl border border-[#E2E4F0] bg-white px-3 text-xs text-slate-900 focus:outline-2 focus:outline-[#4338CA] dark:border-[#262A3E] dark:bg-[#0E1019] dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={passphraseBusy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4338CA] px-3.5 text-xs font-semibold text-white hover:bg-[#3730A3] disabled:opacity-50"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      {passphraseBusy ? 'Encrypting…' : 'Enable passphrase encryption'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPassphraseForm(false);
                        setPassphraseError(null);
                      }}
                      className="h-9 rounded-xl px-3 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#1C2032]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {passphraseError && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400">{passphraseError}</p>
              )}
            </div>

            {/* AI Providers */}
            <div>
              <h2 className="mb-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI providers
              </h2>
              <div className="space-y-3.5">
                {LLM_PROVIDER_IDS.map((pid) => (
                  <KeyCard key={pid} providerId={pid} />
                ))}
              </div>
            </div>

            {/* Web Search Provider (Tavily) */}
            <div>
              <h2 className="mb-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Web search provider
              </h2>
              <KeyCard providerId="tavily" />
            </div>

            {/* Optional tools & sources summary */}
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Optional tools & sources
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Status of quick-toggle grounding sources available in your chat composer.
              </p>

              <div className="mt-3 divide-y divide-[#ECEEF6] overflow-hidden rounded-2xl border border-[#E2E4F0] bg-white dark:divide-[#202436] dark:border-[#24283B] dark:bg-[#131622]">
                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <Globe className="h-4 w-4 text-[#4338CA] dark:text-indigo-400" />
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        Web
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Search live web pages via Tavily when answering questions
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      keys.tavily.status === 'valid'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {keys.tavily.status === 'valid' ? 'Ready' : 'Needs Tavily key'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setView('documents')}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFBFD] dark:hover:bg-[#181C2C]"
                >
                  <div className="flex items-center gap-3">
                    <FileText className="h-4 w-4 text-[#4338CA] dark:text-indigo-400" />
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        Documents
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Reference local PDFs, DOCX, TXT, and Markdown files
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium tabular-nums ${
                      readyDocsCount > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {readyDocsCount > 0 ? `${readyDocsCount} indexed` : 'Manage files →'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsTab('gmail')}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFBFD] dark:hover:bg-[#181C2C]"
                >
                  <div className="flex items-center gap-3">
                    <Mail className="h-4 w-4 text-[#4338CA] dark:text-indigo-400" />
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        Gmail
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Read-only access to search your inbox when toggled on
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      gmailConnected
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {gmailConnected ? 'Connected' : 'Configure →'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================= GMAIL TAB ================= */}
        {settingsTab === 'gmail' && (
          <div className="mt-5 space-y-5">
            <div className="rounded-2xl border border-[#E2E4F0] bg-white p-5 dark:border-[#24283B] dark:bg-[#131622]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAEBFA] text-[#4338CA] dark:bg-[#212543] dark:text-indigo-300">
                    <Mail className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Gmail IMAP (Read-only SSL)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Direct TLS connection to <code>imap.gmail.com:993</code> using a 16-character
                      Google App Password
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                    gmailConnected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {gmailConnected ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                    </>
                  ) : (
                    'Not connected'
                  )}
                </span>
              </div>

              <ul className="mt-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <li>
                  • Strictly read-only (<code>readonly</code> mailbox select +{' '}
                  <code>BODY.PEEK[]</code>) — never marks messages read, sends, or deletes mail.
                </li>
                <li>
                  • Automatically strips spaces and invisible non-breaking spaces (<code>\xa0</code>
                  ) pasted from Google’s App Password screen.
                </li>
                <li>
                  • App Password is kept in memory for this session only and cleared immediately on
                  Disconnect.
                </li>
              </ul>

              {gmailConnected ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-950/25">
                  <div className="text-xs">
                    <div className="font-semibold text-emerald-950 dark:text-emerald-100">
                      {gmailEmail || 'Gmail IMAP connected'}
                    </div>
                    <div className="mt-0.5 tabular-nums text-emerald-800/80 dark:text-emerald-200/80">
                      {gmailMailbox || 'INBOX'} (read-only)
                      {gmailTotalMessages != null
                        ? ` · ${formatNumber(gmailTotalMessages)} messages available`
                        : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setImapAppPassword('');
                      void disconnectGmail();
                    }}
                    className="h-9 rounded-xl border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:border-red-500/40 dark:bg-[#141724] dark:text-red-300 dark:hover:bg-red-950/40"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await connectGmail(imapEmail, imapAppPassword);
                    if (ok) {
                      setImapAppPassword('');
                      setRevealImapPw(false);
                    }
                  }}
                  className="mt-5 space-y-3"
                >
                  <div>
                    <label
                      htmlFor="gmail-imap-email"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Gmail address
                    </label>
                    <input
                      id="gmail-imap-email"
                      type="email"
                      required
                      value={imapEmail}
                      onChange={(e) => setImapEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="mt-1.5 h-10 w-full rounded-xl border border-[#E2E4F0] bg-[#FAFBFD] px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-2 focus:outline-[#4338CA] dark:border-[#262A3E] dark:bg-[#0E1019] dark:text-slate-100 dark:focus:bg-[#141724]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="gmail-imap-password"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        16-character Google App Password
                      </label>
                      {imapAppPassword.length > 0 && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            cleanedImapPwLength === 16
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {cleanedImapPwLength} / 16 clean chars
                        </span>
                      )}
                    </div>
                    <div className="relative mt-1.5">
                      <input
                        id="gmail-imap-password"
                        type={revealImapPw ? 'text' : 'password'}
                        required
                        autoComplete="off"
                        spellCheck={false}
                        value={imapAppPassword}
                        onChange={(e) => setImapAppPassword(e.target.value)}
                        placeholder="xxxx xxxx xxxx xxxx"
                        className="h-10 w-full rounded-xl border border-[#E2E4F0] bg-[#FAFBFD] pl-3.5 pr-10 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:outline-2 focus:outline-[#4338CA] dark:border-[#262A3E] dark:bg-[#0E1019] dark:text-slate-100 dark:focus:bg-[#141724]"
                      />
                      <button
                        type="button"
                        onClick={() => setRevealImapPw((v) => !v)}
                        aria-label={revealImapPw ? 'Hide App Password' : 'Show App Password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {revealImapPw ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={gmailConnecting || !imapEmail.trim() || !imapAppPassword.trim()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#4338CA] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50"
                  >
                    {gmailConnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {gmailConnecting
                        ? 'Testing imap.gmail.com:993…'
                        : 'Connect & test Gmail IMAP'}
                    </span>
                  </button>
                </form>
              )}

              {gmailError && (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-950/30 dark:text-red-200">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-semibold break-words">{gmailError}</div>
                      {gmailHint && (
                        <p className="leading-relaxed text-red-700/90 dark:text-red-200/80">
                          {gmailHint}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Setup checklist */}
            <div className="rounded-2xl border border-[#E2E4F0] bg-[#FAFBFD] p-5 dark:border-[#24283B] dark:bg-[#131622]">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quick Gmail IMAP setup checklist
              </h3>
              <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  <strong>1. Turn on 2-Step Verification</strong> on the same Google account whose
                  email you enter above.
                </li>
                <li>
                  <strong>2. Generate an App Password</strong> in Google Account → Security → 2-Step
                  Verification → App passwords (16 letters). Spaces are cleaned automatically.
                </li>
                <li>
                  <strong>3. Enable IMAP in Gmail:</strong> Gmail Settings (gear) → See all settings
                  → Forwarding and POP/IMAP → Enable IMAP → Save Changes.
                </li>
              </ol>
            </div>
          </div>
        )}

        {/* ================= DATA & PRIVACY TAB ================= */}
        {settingsTab === 'data' && (
          <div className="mt-5 space-y-5">
            {/* Appearance */}
            <div className="rounded-2xl border border-[#E2E4F0] bg-white p-5 dark:border-[#24283B] dark:bg-[#131622]">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Appearance
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Follow your operating system theme or choose light or dark manually.
              </p>
              <div className="mt-3 inline-flex items-center gap-1 rounded-xl border border-[#E2E4F0] bg-[#F5F6FC] p-1 dark:border-[#24283B] dark:bg-[#0E1019]">
                {(
                  [
                    { id: 'system', label: 'System', icon: Monitor },
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'dark', label: 'Dark', icon: Moon },
                  ] as Array<{ id: ThemePreference; label: string; icon: typeof Sun }>
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void setTheme(opt.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#1F2438] dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Export / Import */}
            <div className="rounded-2xl border border-[#E2E4F0] bg-white p-5 dark:border-[#24283B] dark:bg-[#131622]">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Export & import backup
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Export all chats, messages, document metadata, and preferences to a local JSON file.
                API keys are excluded by default.
              </p>

              <label className="mt-3.5 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={includeKeysOnExport}
                  onChange={(e) => setIncludeKeysOnExport(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#4338CA]"
                />
                <span>Include API keys in export (unencrypted JSON — handle carefully)</span>
              </label>

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void exportBackup(includeKeysOnExport).catch((err) => {
                      showToast(
                        err instanceof Error ? err.message : 'Export failed.',
                        'error'
                      );
                    });
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#4338CA] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export JSON backup
                </button>

                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleImportFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E2E4F0] bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-[#262A3E] dark:bg-[#191D2E] dark:text-slate-100 dark:hover:bg-[#22273D]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import JSON backup
                </button>
              </div>

              {importError && (
                <p className="mt-2.5 text-xs text-red-600 dark:text-red-400">{importError}</p>
              )}
            </div>

            {/* Delete all data */}
            <div className="rounded-2xl border border-red-200 bg-red-50/40 p-5 dark:border-red-500/35 dark:bg-red-950/15">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-sm font-semibold text-red-900 dark:text-red-200">
                    Delete all my data
                  </h2>
                  <p className="mt-0.5 text-xs text-red-800/80 dark:text-red-200/75">
                    Permanently deletes all chats, messages, uploaded document vectors, saved API
                    keys, and disconnects Gmail from this browser. Type{' '}
                    <strong className="font-mono">DELETE</strong> below to confirm.
                  </p>

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="Type DELETE to confirm"
                      aria-label="Type DELETE to confirm deleting all data"
                      className="h-9 flex-1 rounded-xl border border-red-300 bg-white px-3 font-mono text-xs text-slate-900 focus:outline-2 focus:outline-red-600 dark:border-red-500/40 dark:bg-[#0E1019] dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={deleteConfirmText !== 'DELETE'}
                      onClick={() => {
                        setDeleteConfirmText('');
                        void wipeAllData();
                      }}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete everything
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Known browser-only risks disclosure */}
            <div className="rounded-2xl border border-[#ECEEF6] bg-[#FAFBFD] p-4 text-xs leading-relaxed text-slate-600 dark:border-[#202436] dark:bg-[#121521] dark:text-slate-400">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Browser-only security notes
              </div>
              <ul className="mt-1.5 space-y-1">
                <li>
                  • Keys stored in browser storage are accessible to anyone with access to this
                  browser profile. Enable passphrase encryption on shared devices.
                </li>
                <li>
                  • Some providers may restrict direct browser CORS requests depending on account or
                  browser extensions; KeyChat never routes traffic through a proxy.
                </li>
                <li>
                  • Large document libraries are bounded by your browser’s IndexedDB storage quota.
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
