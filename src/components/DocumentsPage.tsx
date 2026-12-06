import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  HardDrive,
  KeyRound,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { EMBEDDING_MODELS } from '../providers';
import { isProviderAvailable, useAppStore } from '../state/useAppStore';
import { getStorageUsageEstimate } from '../storage/db';
import type { EmbeddingProviderId } from '../types';
import { getErrorMessage } from '../utils/errors';
import { formatBytes } from '../utils/tokens';
import { VaultUnlockBanner } from './VaultUnlockBanner';

export function DocumentsPage() {
  const documents = useAppStore((s) => s.documents);
  const keys = useAppStore((s) => s.keys);
  const serverGeminiAvailable = useAppStore((s) => s.serverGeminiAvailable);
  const settings = useAppStore((s) => s.settings);
  const vaultLocked = useAppStore((s) => s.vaultLocked);
  const uploadDocument = useAppStore((s) => s.uploadDocument);
  const removeDocument = useAppStore((s) => s.removeDocument);
  const setEmbeddingProvider = useAppStore((s) => s.setEmbeddingProvider);
  const setView = useAppStore((s) => s.setView);

  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [storage, setStorage] = useState<{
    usageBytes: number;
    quotaBytes: number;
    percent: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasOpenAI = keys.openai.status === 'valid';
  const hasGemini = isProviderAvailable('gemini', keys, serverGeminiAvailable);
  const hasAnyEmbeddingProvider = hasOpenAI || hasGemini;

  const activeEmbeddingProvider: EmbeddingProviderId | undefined =
    settings.embeddingProvider &&
    isProviderAvailable(settings.embeddingProvider, keys, serverGeminiAvailable)
      ? settings.embeddingProvider
      : hasOpenAI
      ? 'openai'
      : hasGemini
      ? 'gemini'
      : undefined;

  const mismatchedDocs = activeEmbeddingProvider
    ? documents.filter(
        (d) => d.status === 'ready' && d.embeddingProvider !== activeEmbeddingProvider
      )
    : [];

  useEffect(() => {
    void getStorageUsageEstimate().then(setStorage);
  }, [documents.length]);

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      for (const file of files) {
        try {
          await uploadDocument(file);
        } catch (err) {
          setUploadError(getErrorMessage(err, 'Failed to upload document.'));
        }
      }
    } finally {
      setUploading(false);
      void getStorageUsageEstimate().then(setStorage);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white px-4 py-6 sm:px-8 dark:bg-[#0B0D14]">
      <div className="mx-auto max-w-3xl">
        <button
          type="button"
          onClick={() => setView('chat')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4338CA] hover:underline dark:text-indigo-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to chat
        </button>

        <div className="mt-4">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Documents
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Upload PDF, DOCX, TXT, or Markdown files to search locally in your browser. Files are
            chunked and embedded directly on this device—max 10 MB per document.
          </p>
        </div>

        <div className="mt-5">
          <VaultUnlockBanner />
        </div>

        {/* Embedding provider selector */}
        <div className="mt-5 rounded-2xl border border-[#E2E4F0] bg-[#FAFBFD] p-4 dark:border-[#24283B] dark:bg-[#131622]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Embedding provider
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Used to index chunks and match relevant passages during chat.
              </p>
            </div>

            {hasAnyEmbeddingProvider ? (
              <div className="inline-flex items-center gap-1 rounded-xl border border-[#E2E4F0] bg-white p-1 dark:border-[#262A3E] dark:bg-[#0E1019]">
                <button
                  type="button"
                  disabled={!hasOpenAI}
                  onClick={() => void setEmbeddingProvider('openai')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                    activeEmbeddingProvider === 'openai'
                      ? 'bg-[#4338CA] text-white'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1A1E2F]'
                  }`}
                >
                  OpenAI ({EMBEDDING_MODELS.openai})
                </button>
                <button
                  type="button"
                  disabled={!hasGemini}
                  onClick={() => void setEmbeddingProvider('gemini')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                    activeEmbeddingProvider === 'gemini'
                      ? 'bg-[#4338CA] text-white'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1A1E2F]'
                  }`}
                >
                  Gemini ({EMBEDDING_MODELS.gemini})
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setView('settings', 'keys')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4338CA] px-3.5 text-xs font-semibold text-white hover:bg-[#3730A3] whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Add OpenAI or Gemini key
              </button>
            )}
          </div>

          {!hasAnyEmbeddingProvider && (
            <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
              Uploads are disabled until you add a valid OpenAI or Google Gemini API key in Settings
              for generating local search embeddings.
            </p>
          )}

          {mismatchedDocs.length > 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {mismatchedDocs.length} existing document
                {mismatchedDocs.length === 1 ? ' was' : 's were'} indexed with a different embedding
                provider. Delete and re-upload {mismatchedDocs.length === 1 ? 'it' : 'them'} to
                re-index for <strong>{activeEmbeddingProvider}</strong>, or switch back above.
              </span>
            </div>
          )}
        </div>

        {/* Storage quota warning if near limit or informational */}
        {storage && storage.quotaBytes > 0 && (
          <div
            className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
              storage.percent >= 75
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200'
                : 'border-[#ECEEF6] bg-white text-slate-500 dark:border-[#202436] dark:bg-[#11131D] dark:text-slate-400'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5" />
              Local browser storage used: {formatBytes(storage.usageBytes)} of{' '}
              {formatBytes(storage.quotaBytes)} ({storage.percent}%)
            </span>
            {storage.percent >= 75 && (
              <span className="font-semibold">Approaching browser quota</span>
            )}
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (hasAnyEmbeddingProvider && !vaultLocked) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!hasAnyEmbeddingProvider || vaultLocked) return;
            void processFiles(e.dataTransfer.files);
          }}
          className={`mt-5 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
            !hasAnyEmbeddingProvider || vaultLocked
              ? 'cursor-not-allowed border-[#E2E4F0] bg-slate-50/70 opacity-60 dark:border-[#24283B] dark:bg-[#11131D]'
              : dragging
              ? 'border-[#4338CA] bg-[#F2F3FD] dark:border-indigo-400 dark:bg-[#1B1F3A]'
              : 'border-[#D4D8EC] bg-[#FAFBFD] hover:border-[#4338CA]/60 dark:border-[#2A2F46] dark:bg-[#131622] dark:hover:border-indigo-400/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md"
            disabled={!hasAnyEmbeddingProvider || vaultLocked || uploading}
            onChange={(e) => {
              if (e.target.files) void processFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EAEBFA] text-[#4338CA] dark:bg-[#212543] dark:text-indigo-300">
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Upload className="h-5 w-5" />
            )}
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {uploading ? 'Indexing document…' : 'Drop PDF, DOCX, TXT, or MD files here'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Up to 10 MB per file. Parsed and vectorized locally in your browser.
          </p>
          <button
            type="button"
            disabled={!hasAnyEmbeddingProvider || vaultLocked || uploading}
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 h-10 rounded-xl bg-[#4338CA] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50"
          >
            Choose files
          </button>
        </div>

        {uploadError && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-950/30 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Document list */}
        <div className="mt-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Indexed library ({documents.length})
            </h2>
          </div>

          {documents.length === 0 ? (
            <div className="rounded-2xl border border-[#ECEEF6] bg-[#FAFBFD] p-8 text-center text-xs text-slate-500 dark:border-[#202436] dark:bg-[#121521] dark:text-slate-400">
              No documents uploaded yet. Upload a PDF, DOCX, TXT, or Markdown file above, then turn
              on the <strong>Documents</strong> toggle in any chat.
            </div>
          ) : (
            <div className="divide-y divide-[#ECEEF6] overflow-hidden rounded-2xl border border-[#E2E4F0] bg-white dark:divide-[#202436] dark:border-[#24283B] dark:bg-[#131622]">
              {documents.map((doc) => {
                const isWorking = doc.status === 'parsing' || doc.status === 'embedding';
                const providerMismatch =
                  activeEmbeddingProvider &&
                  doc.status === 'ready' &&
                  doc.embeddingProvider !== activeEmbeddingProvider;

                return (
                  <div key={doc.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F4FA] text-[#4338CA] dark:bg-[#1D2136] dark:text-indigo-300">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {doc.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                            <span>{doc.type.toUpperCase()}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatBytes(doc.size)}</span>
                            {doc.pageCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}
                                </span>
                              </>
                            )}
                            {doc.chunkCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{doc.chunkCount} chunks</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>
                              {doc.embeddingProvider} ({doc.embeddingModel})
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-xs font-medium">
                          {doc.status === 'parsing' && (
                            <span className="inline-flex items-center gap-1 text-[#4338CA] dark:text-indigo-400">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Parsing
                            </span>
                          )}
                          {doc.status === 'embedding' && (
                            <span className="inline-flex items-center gap-1 text-[#4338CA] dark:text-indigo-400">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Embedding
                            </span>
                          )}
                          {doc.status === 'ready' && (
                            <span
                              className={`inline-flex items-center gap-1 ${
                                providerMismatch
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {providerMismatch ? 'Re-index needed' : 'Ready'}
                            </span>
                          )}
                          {doc.status === 'failed' && (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Failed
                            </span>
                          )}
                        </span>

                        <button
                          type="button"
                          onClick={() => void removeDocument(doc.id)}
                          aria-label={`Delete ${doc.name}`}
                          title="Delete document and vectors"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600 dark:hover:bg-[#1E2235] dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {isWorking && (
                      <div className="mt-3">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#22263A]">
                          <div
                            className="h-full rounded-full bg-[#4338CA] transition-all duration-200 dark:bg-indigo-400"
                            style={{ width: `${Math.max(8, doc.progress)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {doc.status === 'failed' && doc.errorMessage && (
                      <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                        {doc.errorMessage}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
