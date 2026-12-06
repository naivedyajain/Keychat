import type { ErrorCode } from '../types';
import { normalizeHttpError, normalizeNetworkError } from '../utils/errors';

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score?: number;
}

export async function validateTavilyKey(
  key: string
): Promise<{ ok: boolean; error?: string; code?: ErrorCode }> {
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: key.trim(),
        query: 'hello',
        max_results: 1,
        search_depth: 'basic',
      }),
    });
    if (res.ok) return { ok: true };
    const body = await res.text().catch(() => '');
    const err = normalizeHttpError(res.status, body, 'tavily');
    return { ok: false, error: err.message, code: err.code };
  } catch (e) {
    const err = normalizeNetworkError(e, 'tavily');
    return { ok: false, error: err.message, code: err.code };
  }
}

export async function tavilySearch(params: {
  apiKey: string;
  query: string;
  maxResults?: number;
  signal?: AbortSignal;
}): Promise<TavilySearchResult[]> {
  const maxResults = Math.max(1, Math.min(10, params.maxResults ?? 5));
  let res: Response;
  try {
    res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: params.apiKey,
        query: params.query,
        max_results: maxResults,
        search_depth: 'basic',
        include_answer: false,
      }),
      signal: params.signal,
    });
  } catch (e) {
    throw normalizeNetworkError(e, 'tavily');
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw normalizeHttpError(res.status, body, 'tavily');
  }

  const json = (await res.json()) as {
    results?: Array<{
      title?: string;
      url?: string;
      content?: string;
      score?: number;
    }>;
  };

  return (json.results || []).map((r) => ({
    title: r.title || r.url || 'Web result',
    url: r.url || '',
    content: r.content || '',
    score: r.score,
  }));
}
