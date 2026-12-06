import type {
  ModelInfo,
  ProviderAdapter,
  StreamEvent,
} from './types';
import { readSseStream } from './types';
import { FALLBACK_MODELS } from './models.config';
import { normalizeHttpError, normalizeNetworkError } from '../utils/errors';
import { generateId } from '../utils/tokens';

function buildGeminiHeaders(key?: string, includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'KeyChat',
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const trimmed = key?.trim();
  if (trimmed) {
    headers['X-Gemini-Api-Key'] = trimmed;
  }
  return headers;
}

export async function checkServerGeminiStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/gemini/status');
    if (!res.ok) return false;
    const data = (await res.json()) as { serverKeyAvailable?: boolean };
    return Boolean(data.serverKeyAvailable);
  } catch {
    return false;
  }
}

export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',

  async listModels(key: string): Promise<ModelInfo[]> {
    try {
      const res = await fetch('/api/gemini/models', {
        method: 'POST',
        headers: buildGeminiHeaders(key),
        body: JSON.stringify({}),
      });
      if (!res.ok) return FALLBACK_MODELS.gemini;
      const json = (await res.json()) as {
        ok?: boolean;
        models?: ModelInfo[];
      };
      return json.models && json.models.length > 0 ? json.models : FALLBACK_MODELS.gemini;
    } catch {
      return FALLBACK_MODELS.gemini;
    }
  },

  async validateKey(key: string) {
    try {
      const res = await fetch('/api/gemini/validate', {
        method: 'POST',
        headers: buildGeminiHeaders(key),
        body: JSON.stringify({}),
      });
      if (res.ok) return { ok: true };
      const body = await res.text().catch(() => '');
      const err = normalizeHttpError(res.status, body, 'gemini');
      return { ok: false, error: err.message, code: err.code };
    } catch (e) {
      const err = normalizeNetworkError(e, 'gemini');
      return { ok: false, error: err.message, code: err.code };
    }
  },

  async *stream(req): AsyncIterable<StreamEvent> {
    let res: Response;
    try {
      res = await fetch('/api/gemini/stream', {
        method: 'POST',
        headers: buildGeminiHeaders(req.key),
        body: JSON.stringify({
          model: req.model,
          system: req.system,
          messages: req.messages,
          tools: req.tools,
        }),
        signal: req.signal,
      });
    } catch (err) {
      if (req.signal.aborted) {
        yield { type: 'done' };
        return;
      }
      yield { type: 'error', error: normalizeNetworkError(err, 'gemini') };
      return;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      yield { type: 'error', error: normalizeHttpError(res.status, errText, 'gemini') };
      return;
    }

    if (!res.body) {
      yield {
        type: 'error',
        error: {
          code: 'UNKNOWN',
          providerId: 'gemini',
          message: 'Gemini returned an empty stream.',
        },
      };
      return;
    }

    try {
      let emittedDone = false;

      for await (const evt of readSseStream(res.body, req.signal)) {
        if (req.signal.aborted) break;
        if (!evt.data) continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(evt.data);
        } catch {
          continue;
        }

        if (parsed.type === 'text_delta' && typeof parsed.text === 'string') {
          yield { type: 'text_delta', text: parsed.text };
        } else if (parsed.type === 'tool_call' && typeof parsed.name === 'string') {
          yield {
            type: 'tool_call',
            id: typeof parsed.id === 'string' && parsed.id ? parsed.id : generateId(),
            name: parsed.name,
            input:
              parsed.input && typeof parsed.input === 'object'
                ? (parsed.input as Record<string, unknown>)
                : {},
          };
        } else if (parsed.type === 'usage') {
          yield {
            type: 'usage',
            inputTokens: typeof parsed.inputTokens === 'number' ? parsed.inputTokens : undefined,
            outputTokens: typeof parsed.outputTokens === 'number' ? parsed.outputTokens : undefined,
          };
        } else if (parsed.type === 'error') {
          const status = typeof parsed.status === 'number' ? parsed.status : 500;
          const message = typeof parsed.message === 'string' ? parsed.message : 'Gemini request failed.';
          yield {
            type: 'error',
            error: normalizeHttpError(status, JSON.stringify({ error: { message } }), 'gemini'),
          };
          return;
        } else if (parsed.type === 'done') {
          emittedDone = true;
          yield { type: 'done' };
          return;
        }
      }

      if (!emittedDone) {
        yield { type: 'done' };
      }
    } catch (err) {
      if (req.signal.aborted) {
        yield { type: 'done' };
        return;
      }
      yield { type: 'error', error: normalizeNetworkError(err, 'gemini') };
    }
  },
};
