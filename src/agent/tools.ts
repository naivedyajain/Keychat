import type {
  ChatToggles,
  Citation,
  EmbeddingProviderId,
  ToolSpec,
  ToolStepRecord,
} from '../types';
import { gmailRead, gmailSearch, isGmailSessionConfigured } from '../integrations/gmail';
import { tavilySearch } from '../integrations/tavily';
import { searchLocalDocuments } from '../rag/search';
import { getRawApiKey } from '../storage/keys';
import { redactSecrets } from '../utils/errors';

export const WEB_SEARCH_TOOL: ToolSpec = {
  name: 'web_search',
  description:
    'Search the live web for up-to-date facts, news, weather, or external references. Returns titles, URLs, and snippets.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search query string.',
      },
      max_results: {
        type: 'number',
        description: 'Maximum number of web results to return (1-8, default 5).',
      },
    },
    required: ['query'],
  },
};

export const SEARCH_DOCUMENTS_TOOL: ToolSpec = {
  name: 'search_documents',
  description:
    'Search semantically across the user’s locally uploaded documents (PDF, DOCX, TXT, MD). Returns matching excerpts with file names and page numbers.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Natural language search query to match relevant document excerpts.',
      },
      top_k: {
        type: 'number',
        description: 'Number of top matching chunks to return (default 5).',
      },
    },
    required: ['query'],
  },
};

export const GMAIL_SEARCH_TOOL: ToolSpec = {
  name: 'gmail_search',
  description:
    'Search the user’s Gmail inbox (read-only) using standard Gmail search syntax (e.g., "from:alice is:unread", "invoice newer_than:30d", or "" for latest emails). Returns message IDs, sender, subject, date, and snippet.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Gmail search query string (pass empty string "" for latest messages).',
      },
      max_results: {
        type: 'number',
        description: 'Maximum number of messages to return (1-15, default 10).',
      },
    },
    required: ['query'],
  },
};

export const GMAIL_READ_TOOL: ToolSpec = {
  name: 'gmail_read',
  description:
    'Read the full text body of a single Gmail message by its message_id (read-only).',
  parameters: {
    type: 'object',
    properties: {
      message_id: {
        type: 'string',
        description: 'The Gmail message ID returned from gmail_search.',
      },
    },
    required: ['message_id'],
  },
};

export function getEnabledToolSpecs(toggles: ChatToggles): ToolSpec[] {
  const tools: ToolSpec[] = [];
  if (toggles.web) tools.push(WEB_SEARCH_TOOL);
  if (toggles.docs) tools.push(SEARCH_DOCUMENTS_TOOL);
  if (toggles.gmail) tools.push(GMAIL_SEARCH_TOOL, GMAIL_READ_TOOL);
  return tools;
}

export function formatToolActivityLabel(
  toolName: ToolStepRecord['toolName'],
  input: Record<string, unknown>
): string {
  const query = typeof input.query === 'string' ? input.query.trim() : '';
  switch (toolName) {
    case 'web_search':
      return query ? `Searching the web for “${query}”` : 'Searching the web';
    case 'search_documents':
      return query ? `Searching your documents for “${query}”` : 'Searching your documents';
    case 'gmail_search':
      return query ? `Searching Gmail for “${query}”` : 'Reading recent Gmail messages';
    case 'gmail_read':
      return 'Reading Gmail message';
  }
}

function wrapUntrustedData(source: string, body: string): string {
  const safeBody = redactSecrets(body);
  return [
    `<<<BEGIN_UNTRUSTED_TOOL_DATA source="${source}">>>`,
    safeBody,
    `<<<END_UNTRUSTED_TOOL_DATA>>>`,
  ].join('\n');
}

export interface ToolExecutionContext {
  embeddingProvider?: EmbeddingProviderId;
  serverGeminiAvailable?: boolean;
  docFilter?: string[];
  signal: AbortSignal;
  onGmailExpired?: () => void;
}

export interface ToolExecutionResult {
  content: string;
  summary: string;
  preview: string;
  citations: Citation[];
  isError?: boolean;
  sourceKind: 'web' | 'docs' | 'gmail';
}

export async function executeLocalTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  if (name === 'web_search') {
    const query = String(input.query ?? '').trim();
    const maxResults = typeof input.max_results === 'number' ? input.max_results : 5;
    const tavilyKey = await getRawApiKey('tavily');
    if (!tavilyKey) {
      return {
        sourceKind: 'web',
        isError: true,
        summary: 'Tavily API key not configured',
        preview: 'Add a Tavily API key in Settings to use web search.',
        citations: [],
        content: wrapUntrustedData(
          'web_search',
          'Error: No Tavily API key is configured. Ask the user to add one in Settings.'
        ),
      };
    }

    const results = await tavilySearch({
      apiKey: tavilyKey,
      query,
      maxResults,
      signal: ctx.signal,
    });

    const citations: Citation[] = results
      .filter((r) => r.url)
      .map((r, i) => ({
        id: `web-${Date.now()}-${i}`,
        type: 'web',
        title: r.title,
        url: r.url,
        snippet: r.content.slice(0, 220),
      }));

    const formatted =
      results.length === 0
        ? 'No web search results found.'
        : results
            .map(
              (r, i) =>
                `[${i + 1}] Title: ${r.title}\nURL: ${r.url}\nSnippet: ${r.content.slice(0, 1200)}`
            )
            .join('\n\n');

    return {
      sourceKind: 'web',
      summary: `Found ${results.length} web ${results.length === 1 ? 'result' : 'results'}`,
      preview: results.map((r) => `• ${r.title} (${r.url})`).join('\n') || 'No results.',
      citations,
      content: wrapUntrustedData('web_search', formatted),
    };
  }

  if (name === 'search_documents') {
    const query = String(input.query ?? '').trim();
    const topK = typeof input.top_k === 'number' ? input.top_k : 5;
    if (!ctx.embeddingProvider) {
      return {
        sourceKind: 'docs',
        isError: true,
        summary: 'No embedding provider configured',
        preview: 'Configure an OpenAI or Gemini API key to search documents.',
        citations: [],
        content: wrapUntrustedData(
          'search_documents',
          'Error: No embedding provider (OpenAI or Gemini) is configured.'
        ),
      };
    }

    const rawEmbedKey = await getRawApiKey(ctx.embeddingProvider);
    const canUseServerGemini =
      ctx.embeddingProvider === 'gemini' && Boolean(ctx.serverGeminiAvailable);
    if (!rawEmbedKey && !canUseServerGemini) {
      return {
        sourceKind: 'docs',
        isError: true,
        summary: 'Embedding key unavailable',
        preview: `Unlock or configure your ${ctx.embeddingProvider} key to search documents.`,
        citations: [],
        content: wrapUntrustedData(
          'search_documents',
          `Error: API key for embedding provider (${ctx.embeddingProvider}) is not available.`
        ),
      };
    }

    const { hits, skippedMismatchCount } = await searchLocalDocuments({
      query,
      topK,
      embeddingProvider: ctx.embeddingProvider,
      apiKey: rawEmbedKey || '',
      docFilter: ctx.docFilter,
    });

    const citations: Citation[] = hits.map((h, i) => ({
      id: `doc-${h.docId}-p${h.page}-${i}`,
      type: 'document',
      title: h.docName,
      docId: h.docId,
      page: h.page,
      snippet: h.text.slice(0, 240),
    }));

    const note =
      skippedMismatchCount > 0
        ? `\n\n(Note: ${skippedMismatchCount} document(s) were indexed with a different embedding provider and skipped.)`
        : '';

    const formatted =
      hits.length === 0
        ? `No matching excerpts found in the user's documents.${note}`
        : hits
            .map(
              (h, i) =>
                `[${i + 1}] Document: ${h.docName} (Page ${h.page}, relevance ${h.score.toFixed(
                  2
                )})\nExcerpt:\n${h.text}`
            )
            .join('\n\n') + note;

    return {
      sourceKind: 'docs',
      summary: `Found ${hits.length} matching ${hits.length === 1 ? 'excerpt' : 'excerpts'}`,
      preview:
        hits.map((h) => `• ${h.docName} (p. ${h.page})`).join('\n') || 'No matching excerpts.',
      citations,
      content: wrapUntrustedData('search_documents', formatted),
    };
  }

  if (name === 'gmail_search') {
    const query = String(input.query ?? '');
    const maxResults = typeof input.max_results === 'number' ? input.max_results : 10;

    if (!isGmailSessionConfigured()) {
      ctx.onGmailExpired?.();
      return {
        sourceKind: 'gmail',
        isError: true,
        summary: 'Gmail not connected',
        preview: 'Connect Gmail via IMAP in Settings → Gmail first.',
        citations: [],
        content: wrapUntrustedData(
          'gmail_search',
          'Error: Gmail is not connected. Ask the user to connect Gmail in Settings → Gmail.'
        ),
      };
    }

    const messages = await gmailSearch({
      query,
      maxResults,
      signal: ctx.signal,
    });

    const formatted =
      messages.length === 0
        ? 'No Gmail messages matched that query.'
        : messages
            .map(
              (m, i) =>
                `[${i + 1}] message_id: ${m.id}\nFrom: ${m.from}\nSubject: ${m.subject}\nDate: ${m.date}\nSnippet: ${m.snippet}`
            )
            .join('\n\n');

    const citations: Citation[] = messages.slice(0, 5).map((m) => ({
      id: `gmail-${m.id}`,
      type: 'gmail',
      title: m.subject,
      messageId: m.id,
      snippet: `${m.from} · ${m.date}`,
    }));

    return {
      sourceKind: 'gmail',
      summary: `Found ${messages.length} ${messages.length === 1 ? 'email' : 'emails'}`,
      preview:
        messages.map((m) => `• ${m.subject} — ${m.from}`).join('\n') || 'No matching emails.',
      citations,
      content: wrapUntrustedData('gmail_search', formatted),
    };
  }

  if (name === 'gmail_read') {
    const messageId = String(input.message_id ?? '').trim();
    if (!isGmailSessionConfigured()) {
      ctx.onGmailExpired?.();
      return {
        sourceKind: 'gmail',
        isError: true,
        summary: 'Gmail not connected',
        preview: 'Connect Gmail via IMAP in Settings → Gmail first.',
        citations: [],
        content: wrapUntrustedData(
          'gmail_read',
          'Error: Gmail is not connected. Ask the user to connect Gmail in Settings → Gmail.'
        ),
      };
    }

    const msg = await gmailRead({
      messageId,
      signal: ctx.signal,
    });

    const formatted = `From: ${msg.from}\nTo: ${msg.to}\nDate: ${msg.date}\nSubject: ${msg.subject}\n\nBody:\n${msg.body}`;

    return {
      sourceKind: 'gmail',
      summary: `Read “${msg.subject}”`,
      preview: `From ${msg.from} (${msg.date})`,
      citations: [
        {
          id: `gmail-${msg.id}`,
          type: 'gmail',
          title: msg.subject,
          messageId: msg.id,
          snippet: `${msg.from} · ${msg.date}`,
        },
      ],
      content: wrapUntrustedData('gmail_read', formatted),
    };
  }

  return {
    sourceKind: 'web',
    isError: true,
    summary: `Unknown tool "${name}"`,
    preview: '',
    citations: [],
    content: wrapUntrustedData(name, `Error: Unknown tool "${name}".`),
  };
}
