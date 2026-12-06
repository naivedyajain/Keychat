import { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Globe,
  Loader2,
  Mail,
} from 'lucide-react';
import type { ToolStepRecord } from '../types';

function StepIcon({ toolName }: { toolName: ToolStepRecord['toolName'] }) {
  switch (toolName) {
    case 'web_search':
      return <Globe className="h-3.5 w-3.5 shrink-0 text-[#4338CA] dark:text-indigo-400" />;
    case 'search_documents':
      return <FileText className="h-3.5 w-3.5 shrink-0 text-[#4338CA] dark:text-indigo-400" />;
    case 'gmail_search':
    case 'gmail_read':
      return <Mail className="h-3.5 w-3.5 shrink-0 text-[#4338CA] dark:text-indigo-400" />;
  }
}

export function ToolStep({ step }: { step: ToolStepRecord }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-[#E4E6F0] bg-[#FAFBFD] text-xs dark:border-[#24283B] dark:bg-[#121521]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-[#F2F4FA] dark:hover:bg-[#191D2E]"
      >
        {step.status === 'running' ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#4338CA] dark:text-indigo-400" />
        ) : step.status === 'error' ? (
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
        ) : (
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        <StepIcon toolName={step.toolName} />
        <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">
          {step.label}
        </span>
        {step.summary && step.status !== 'running' && (
          <span className="hidden sm:inline shrink-0 text-slate-500 dark:text-slate-400">
            {step.summary}
          </span>
        )}
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-[#E4E6F0] px-3 py-2.5 text-slate-600 dark:border-[#24283B] dark:text-slate-300">
          {step.summary && (
            <div className="mb-1.5 font-medium text-slate-700 dark:text-slate-200">
              {step.summary}
            </div>
          )}
          {step.resultPreview && (
            <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {step.resultPreview}
            </pre>
          )}
          {!step.resultPreview && step.status === 'running' && (
            <p className="text-slate-500 dark:text-slate-400">Running locally in browser…</p>
          )}
        </div>
      )}
    </div>
  );
}
