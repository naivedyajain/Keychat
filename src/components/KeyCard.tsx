import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Trash2,
} from 'lucide-react';
import { PROVIDER_META } from '../providers';
import { useAppStore } from '../state/useAppStore';
import type { KeyProviderId } from '../types';
import { formatDateShort } from '../utils/tokens';
import { ProviderIcon } from './ProviderIcon';

export function KeyCard({ providerId }: { providerId: KeyProviderId }) {
  const meta = PROVIDER_META[providerId];
  const keyInfo = useAppStore((s) => s.keys[providerId]);
  const serverGeminiAvailable = useAppStore((s) => s.serverGeminiAvailable);
  const vaultLocked = useAppStore((s) => s.vaultLocked);
  const saveAndTestKey = useAppStore((s) => s.saveAndTestKey);
  const testSavedKey = useAppStore((s) => s.testSavedKey);
  const removeKey = useAppStore((s) => s.removeKey);

  const [draft, setDraft] = useState('');
  const [revealDraft, setRevealDraft] = useState(false);
  const [testing, setTesting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const hasSavedKey = keyInfo.status !== 'not_set';
  const usingServerGemini = providerId === 'gemini' && serverGeminiAvailable && !hasSavedKey;
  const isInvalid = keyInfo.status === 'invalid';
  const isValid = keyInfo.status === 'valid';
  const displayError = localError || (isInvalid ? keyInfo.lastError : null);

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (vaultLocked) {
      setLocalError('Unlock your passphrase vault above before modifying or testing keys.');
      return;
    }

    setTesting(true);
    setLocalError(null);
    try {
      if (draft.trim()) {
        const res = await saveAndTestKey(providerId, draft);
        if (res.ok) {
          setDraft('');
          setRevealDraft(false);
        } else {
          setLocalError(res.error || 'Key validation failed.');
        }
      } else if (hasSavedKey) {
        const res = await testSavedKey(providerId);
        if (!res.ok) {
          setLocalError(res.error || 'Key validation failed.');
        }
      } else {
        setLocalError(`Paste your ${meta.keyLabel} first.`);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = async () => {
    await removeKey(providerId);
    setDraft('');
    setLocalError(null);
    setConfirmDelete(false);
  };

  return (
    <div
      className={`rounded-2xl border bg-white p-5 transition-colors dark:bg-[#131622] ${
        isInvalid || localError
          ? 'border-red-300 dark:border-red-500/50'
          : 'border-[#E2E4F0] dark:border-[#24283B]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F3F4FA] text-slate-800 dark:bg-[#1C2032] dark:text-slate-100">
            <ProviderIcon providerId={providerId} size={20} />
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {meta.name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{meta.tagline}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs font-medium">
          {isValid && (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Valid
            </span>
          )}
          {isInvalid && (
            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
              <AlertCircle className="h-3.5 w-3.5" />
              Invalid
            </span>
          )}
          {usingServerGemini && (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Connected
            </span>
          )}
          {!hasSavedKey && !usingServerGemini && (
            <span className="text-slate-400 dark:text-slate-500">Not set</span>
          )}
        </div>
      </div>

      <form onSubmit={handleAction} className="mt-4">
        <div className="flex items-center justify-between">
          <label
            htmlFor={`key-input-${providerId}`}
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            {meta.keyLabel}
          </label>
          {hasSavedKey && !draft && (
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              Saved: {keyInfo.masked}
            </span>
          )}
        </div>

        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <input
              id={`key-input-${providerId}`}
              type={revealDraft ? 'text' : 'password'}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (localError) setLocalError(null);
              }}
              disabled={vaultLocked || testing}
              autoComplete="off"
              spellCheck={false}
              placeholder={
                hasSavedKey
                  ? `${keyInfo.masked} (paste new key to replace)`
                  : usingServerGemini
                  ? 'Using app Gemini key (paste your own to override)'
                  : meta.keyPlaceholder
              }
              className={`h-10 w-full rounded-xl border bg-[#FAFBFD] pl-3.5 pr-10 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:outline-2 focus:outline-offset-0 focus:outline-[#4338CA] disabled:opacity-60 dark:bg-[#0E1019] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-[#141724] ${
                isInvalid || localError
                  ? 'border-red-300 dark:border-red-500/50'
                  : 'border-[#E2E4F0] dark:border-[#262A3E]'
              }`}
            />
            {draft && (
              <button
                type="button"
                onClick={() => setRevealDraft((v) => !v)}
                aria-label={revealDraft ? 'Hide API key' : 'Show API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {revealDraft ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={testing || vaultLocked || (!draft.trim() && !hasSavedKey)}
              className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                draft.trim() || isInvalid || !hasSavedKey
                  ? 'bg-[#4338CA] text-white hover:bg-[#3730A3]'
                  : 'border border-[#E2E4F0] bg-white text-slate-800 hover:bg-slate-50 dark:border-[#262A3E] dark:bg-[#191D2E] dark:text-slate-100 dark:hover:bg-[#22273D]'
              }`}
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {draft.trim()
                ? isInvalid
                  ? 'Save & reconnect'
                  : 'Save & Test'
                : hasSavedKey
                ? 'Test key'
                : 'Save & Test'}
            </button>

            {hasSavedKey &&
              (confirmDelete ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="h-10 rounded-xl bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="h-10 rounded-xl border border-[#E2E4F0] px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#262A3E] dark:text-slate-300 dark:hover:bg-[#1D2133]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label={`Delete ${meta.name} key`}
                  title="Delete key"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-transparent text-slate-400 transition-colors hover:border-[#E2E4F0] hover:bg-slate-50 hover:text-red-600 dark:hover:border-[#262A3E] dark:hover:bg-[#1C2032] dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ))}
          </div>
        </div>

        {displayError && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">{displayError}</p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          {isValid && keyInfo.verifiedAt && (
            <>
              <span>Verified {formatDateShort(keyInfo.verifiedAt)}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <a
            href={meta.consoleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#4338CA] hover:underline dark:text-indigo-400"
          >
            {meta.consoleLabel}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </form>
    </div>
  );
}
