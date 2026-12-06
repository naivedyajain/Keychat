import type {
  ModelInfo,
  NeutralMessage,
  ProviderAdapter,
  StreamEvent,
} from './types';
import { readSseStream } from './types';
import { FALLBACK_MODELS } from './models.config';
import { normalizeHttpError, normalizeNetworkError } from '../utils/errors';

interface AnthropicBlock {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  is_error?: boolean;
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: AnthropicBlock[];
}

function translateToAnthropicMessages(messages: NeutralMessage[]): AnthropicMessage[] {
  const out: AnthropicMessage[] = [];

  for (const msg of messages) {
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const blocks: AnthropicBlock[] = [];

    for (const b of msg.content) {
      if (b.type === 'text' && b.text) {
        blocks.push({ type: 'text', text: b.text });
      } else if (b.type === 'tool_use') {
        blocks.push({
          type: 'tool_use',
          id: b.id,
          name: b.name,
          input: b.input ?? {},
        });
      } else if (b.type === 'tool_result') {
        blocks.push({
          type: 'tool_result',
          tool_use_id: b.toolUseId,
          content: b.content,
          ...(b.isError ? { is_error: true } : {}),
        });
      }
    }

    if (blocks.length === 0) continue;

    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      out.push({ role, content: blocks });
    }
  }

  return out;
}

const ANTHROPIC_HEADERS = (key: string): Record<string, string> => ({
  'Content-Type': 'application/json',
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true',
});

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',

  async listModels(key: string): Promise<ModelInfo[]> {
    try {
      const res = await fetch('https://api.anthropic.com/v1/models?limit=30', {
        headers: ANTHROPIC_HEADERS(key),
      });
      if (!res.ok) return FALLBACK_MODELS.anthropic;
      const json = (await res.json()) as {
        data?: Array<{ id: string; display_name?: string }>;
      };
      const models = (json.data || []).map<ModelInfo>((m) => ({
        id: m.id,
        name: m.display_name || m.id,
        providerId: 'anthropic',
        supportsTools: true,
      }));
      return models.length > 0 ? models : FALLBACK_MODELS.anthropic;
    } catch {
      return FALLBACK_MODELS.anthropic;
    }
  },

  async validateKey(key: string) {
    try {
      const res = await fetch('https://api.anthropic.com/v1/models?limit=1', {
        headers: ANTHROPIC_HEADERS(key),
      });
      if (res.ok) return { ok: true };
      const body = await res.text().catch(() => '');
      const err = normalizeHttpError(res.status, body, 'anthropic');
      return { ok: false, error: err.message, code: err.code };
    } catch (e) {
      const err = normalizeNetworkError(e, 'anthropic');
      return { ok: false, error: err.message, code: err.code };
    }
  },

  async *stream(req): AsyncIterable<StreamEvent> {
    const payload: Record<string, unknown> = {
      model: req.model,
      max_tokens: 4096,
      stream: true,
      messages: translateToAnthropicMessages(req.messages),
    };

    if (req.system) {
      payload.system = req.system;
    }

    if (req.tools && req.tools.length > 0) {
      payload.tools = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    let res: Response;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: ANTHROPIC_HEADERS(req.key),
        body: JSON.stringify(payload),
        signal: req.signal,
      });
    } catch (err) {
      if (req.signal.aborted) {
        yield { type: 'done' };
        return;
      }
      yield { type: 'error', error: normalizeNetworkError(err, 'anthropic') };
      return;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      yield { type: 'error', error: normalizeHttpError(res.status, errText, 'anthropic') };
      return;
    }

    if (!res.body) {
      yield {
        type: 'error',
        error: {
          code: 'UNKNOWN',
          providerId: 'anthropic',
          message: 'Anthropic returned an empty stream.',
        },
      };
      return;
    }

    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    let activeTool: { id: string; name: string; jsonBuf: string } | null = null;

    try {
      for await (const evt of readSseStream(res.body, req.signal)) {
        if (req.signal.aborted) break;
        if (!evt.data) continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(evt.data);
        } catch {
          continue;
        }

        const type = parsed.type as string | undefined;

        if (type === 'message_start') {
          const msg = parsed.message as { usage?: { input_tokens?: number } } | undefined;
          if (msg?.usage?.input_tokens != null) {
            inputTokens = msg.usage.input_tokens;
            yield { type: 'usage', inputTokens, outputTokens };
          }
        } else if (type === 'content_block_start') {
          const block = parsed.content_block as
            | { type?: string; id?: string; name?: string }
            | undefined;
          if (block?.type === 'tool_use' && block.id && block.name) {
            activeTool = { id: block.id, name: block.name, jsonBuf: '' };
          }
        } else if (type === 'content_block_delta') {
          const delta = parsed.delta as
            | { type?: string; text?: string; partial_json?: string }
            | undefined;
          if (delta?.type === 'text_delta' && delta.text) {
            yield { type: 'text_delta', text: delta.text };
          } else if (delta?.type === 'input_json_delta' && activeTool && delta.partial_json) {
            activeTool.jsonBuf += delta.partial_json;
          }
        } else if (type === 'content_block_stop') {
          if (activeTool) {
            let input: Record<string, unknown> = {};
            try {
              input = activeTool.jsonBuf ? JSON.parse(activeTool.jsonBuf) : {};
            } catch {
              input = {};
            }
            yield {
              type: 'tool_call',
              id: activeTool.id,
              name: activeTool.name,
              input,
            };
            activeTool = null;
          }
        } else if (type === 'message_delta') {
          const usage = parsed.usage as { output_tokens?: number } | undefined;
          if (usage?.output_tokens != null) {
            outputTokens = usage.output_tokens;
            yield { type: 'usage', inputTokens, outputTokens };
          }
        } else if (type === 'error') {
          const errObj = parsed.error as { message?: string } | undefined;
          yield {
            type: 'error',
            error: {
              code: 'UNKNOWN',
              providerId: 'anthropic',
              message: errObj?.message || 'Anthropic stream error.',
            },
          };
          return;
        }
      }

      yield { type: 'done' };
    } catch (err) {
      if (req.signal.aborted) {
        yield { type: 'done' };
        return;
      }
      yield { type: 'error', error: normalizeNetworkError(err, 'anthropic') };
    }
  },
};
