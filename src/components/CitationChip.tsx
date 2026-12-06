import { useState } from 'react';
import { ExternalLink, FileText, Globe, Mail, X } from 'lucide-react';
import type { Citation } from '../types';

function safeHostname(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function CitationList({ citations }: { citations: Citation[] }) {
  const [selected, setSelected] = useState<Citation | null>(null);

  if (!citations.length) return null;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {citations.map((c) => {
          if (c.type === 'web' && c.url) {
            const safeUrl =
              c.url.startsWith('https://') || c.url.startsWith('http://') ? c.url : undefined;
            if (!safeUrl) return null;
            return (
              <a
                key={c.id}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-[240px] items-center gap-1.5 rounded-lg border border-[#E2E4F0] bg-[#FAFBFD] px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-[#4338CA]/40 hover:bg-[#F2F3FD] hover:text-[#3129B8] dark:border-[#262A3E] dark:bg-[#141724] dark:text-slate-300 dark:hover:border-indigo-400/40 dark:hover:text-indigo-300"
              >
                <Globe className="h-3 w-3 shrink-0 text-[#4338CA] dark:text-indigo-400" />
                <span className="truncate">{c.title || safeHostname(c.url)}</span>
                <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
              </a>
            );
          }

          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelected(selected?.id === c.id ? null : c)}
              className={`inline-flex max-w-[250px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                selected?.id === c.id
                  ? 'border-[#4338CA] bg-[#EAEBFA] text-[#3129B8] dark:border-indigo-400 dark:bg-[#222644] dark:text-indigo-200'
                  : 'border-[#E2E4F0] bg-[#FAFBFD] text-slate-700 hover:border-[#4338CA]/40 hover:bg-[#F2F3FD] dark:border-[#262A3E] dark:bg-[#141724] dark:text-slate-300 dark:hover:border-indigo-400/40'
              }`}
            >
              {c.type === 'document' ? (
                <FileText className="h-3 w-3 shrink-0 text-[#4338CA] dark:text-indigo-400" />
              ) : (
                <Mail className="h-3 w-3 shrink-0 text-[#4338CA] dark:text-indigo-400" />
              )}
              <span className="truncate">{c.title}</span>
              {c.type === 'document' && c.page != null && (
                <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  p.{c.page}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="mt-2 rounded-xl border border-[#E2E4F0] bg-[#FAFBFD] p-3 text-xs dark:border-[#262A3E] dark:bg-[#141724]">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {selected.title}
              {selected.type === 'document' && selected.page != null
                ? ` · Page ${selected.page}`
                : ''}
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close source preview"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-[#222638] dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {selected.snippet && (
            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-600 dark:text-slate-300">
              {selected.snippet}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
