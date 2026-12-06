import type {
  LLMProviderId,
  ModelInfo,
  NeutralMessage,
  ProviderAdapter,
  StreamEvent,
  ToolSpec,
} from './types';
import { readSseStream } from './types';
import { FALLBACK_MODELS } from './models.config';
import { normalizeHttpError, normalizeNetworkError } from '../utils/errors';
import { generateId } from '../utils/tokens';

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

function translateToOpenAIMessages(
  messages: NeutralMessage[],
  system?: string
): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];
  if (system) {
    out.push({ role: 'system', content: system });
  }

  for (const msg of messages) {
    if (msg.role === 'user') {
      const text = msg.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
      out.push({ role: 'user', content: text });
    } else if (msg.role === 'assistant') {
      const text = msg.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
      const toolCalls = msg.content
        .filter(
          (b): b is { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> } =>
            b.type === 'tool_use'
        )
        .map((b) => ({
          id: b.id,
          type: 'function' as const,
          function: {
            name: b.name,
            arguments: JSON.stringify(b.input ?? {}),
          },
        }));

      out.push({
        role: 'assistant',
        content: text || null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
    } else if (msg.role === 'tool') {
      for (const b of msg.content) {
        if (b.type === 'tool_result') {
          out.push({
            role: 'tool',
            tool_call_id: b.toolUseId,
            content: b.content,
          });
        }
      }
    }
  }

  return out;
}

export async function* streamOpenAICompatible(params: {
  providerId: LLMProviderId;
  baseUrl: string;
  key: string;
  model: string;
  system?: string;
  messages: NeutralMessage[];
  tools?: ToolSpec[];
  signal: AbortSignal;
}): AsyncIterable<StreamEvent> {
  const body: Record<string, unknown> = {
    model: params.model,
    messages: translateToOpenAIMessages(params.messages, params.system),
    stream: true,
    stream_options: { include_usage: true },
  };

  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
  }

  let res: Response;
  try {
    res = await fetch(`${params.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.key}`,
      },
      body: JSON.stringify(body),
      signal: params.signal,
    });
  } catch (err) {
    if (params.signal.aborted) {
      yield { type: 'done' };
      return;
    }
    yield { type: 'error', error: normalizeNetworkError(err, params.providerId) };
    return;
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    yield { type: 'error', error: normalizeHttpError(res.status, errText, params.providerId) };
    return;
  }

  if (!res.body) {
    yield {
      type: 'error',
      error: {
        code: 'UNKNOWN',
        providerId: params.providerId,
        message: 'Provider returned an empty stream.',
      },
    };
    return;
  }

  const toolAccumulator = new Map<
    number,
    { id: string; name: string; argsBuf: string }
  >();
  let emittedToolCalls = false;

  try {
    for await (const evt of readSseStream(res.body, params.signal)) {
      if (params.signal.aborted) break;
      if (!evt.data || evt.data === '[DONE]') continue;

      let chunk: Record<string, unknown>;
      try {
        chunk = JSON.parse(evt.data);
      } catch {
        continue;
      }

      const usage = chunk.usage as
        | { prompt_tokens?: number; completion_tokens?: number }
        | undefined;
      if (usage) {
        yield {
          type: 'usage',
          inputTokens: usage.prompt_tokens,
          outputTokens: usage.completion_tokens,
        };
      }

      const choices = chunk.choices as
        | Array<{
            delta?: {
              content?: string;
              tool_calls?: Array<{
                index: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
            finish_reason?: string | null;
          }>
        | undefined;

      const choice = choices?.[0];
      if (!choice) continue;

      if (choice.delta?.content) {
        yield { type: 'text_delta', text: choice.delta.content };
      }

      if (choice.delta?.tool_calls) {
        for (const tc of choice.delta.tool_calls) {
          const existing = toolAccumulator.get(tc.index) || {
            id: tc.id || generateId(),
            name: '',
            argsBuf: '',
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.argsBuf += tc.function.arguments;
          toolAccumulator.set(tc.index, existing);
        }
      }

      if (choice.finish_reason === 'tool_calls' && toolAccumulator.size > 0 && !emittedToolCalls) {
        emittedToolCalls = true;
        const entries = Array.from(toolAccumulator.entries()).sort((a, b) => a[0] - b[0]);
        for (const [, tc] of entries) {
          let parsedInput: Record<string, unknown> = {};
          try {
            parsedInput = tc.argsBuf ? JSON.parse(tc.argsBuf) : {};
          } catch {
            parsedInput = {};
          }
          yield {
            type: 'tool_call',
            id: tc.id,
            name: tc.name,
            input: parsedInput,
          };
        }
      }
    }

    if (!emittedToolCalls && toolAccumulator.size > 0 && !params.signal.aborted) {
      const entries = Array.from(toolAccumulator.entries()).sort((a, b) => a[0] - b[0]);
      for (const [, tc] of entries) {
        let parsedInput: Record<string, unknown> = {};
        try {
          parsedInput = tc.argsBuf ? JSON.parse(tc.argsBuf) : {};
        } catch {
          parsedInput = {};
        }
        yield {
          type: 'tool_call',
          id: tc.id,
          name: tc.name,
          input: parsedInput,
        };
      }
    }

    yield { type: 'done' };
  } catch (err) {
    if (params.signal.aborted) {
      yield { type: 'done' };
      return;
    }
    yield { type: 'error', error: normalizeNetworkError(err, params.providerId) };
  }
}

const EXCLUDE_OPENAI_PATTERNS = [
  'embedding',
  'whisper',
  'tts',
  'dall-e',
  'moderation',
  'realtime',
  'audio',
  'transcribe',
  'babbage',
  'davinci',
  'image',
  'sora',
  'search-preview',
];

function isOpenAIChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  if (EXCLUDE_OPENAI_PATTERNS.some((p) => lower.includes(p))) return false;
  return (
    lower.startsWith('gpt-') ||
    lower.startsWith('o1') ||
    lower.startsWith('o3') ||
    lower.startsWith('o4') ||
    lower.startsWith('chatgpt-')
  );
}

function openAISupportsTools(id: string): boolean {
  const lower = id.toLowerCase();
  if (lower.startsWith('o1-mini') || lower.startsWith('o1-preview')) return false;
  return true;
}

export const openaiAdapter: ProviderAdapter = {
  id: 'openai',

  async listModels(key: string): Promise<ModelInfo[]> {
    try {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (!res.ok) return FALLBACK_MODELS.openai;
      const json = (await res.json()) as { data?: Array<{ id: string; created?: number }> };
      const models = (json.data || [])
        .filter((m) => isOpenAIChatModel(m.id))
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .slice(0, 25)
        .map<ModelInfo>((m) => ({
          id: m.id,
          name: m.id,
          providerId: 'openai',
          supportsTools: openAISupportsTools(m.id),
        }));
      return models.length > 0 ? models : FALLBACK_MODELS.openai;
    } catch {
      return FALLBACK_MODELS.openai;
    }
  },

  async validateKey(key: string) {
    try {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (res.ok) return { ok: true };
      const body = await res.text().catch(() => '');
      const err = normalizeHttpError(res.status, body, 'openai');
      return { ok: false, error: err.message, code: err.code };
    } catch (e) {
      const err = normalizeNetworkError(e, 'openai');
      return { ok: false, error: err.message, code: err.code };
    }
  },

  stream(req) {
    return streamOpenAICompatible({
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      ...req,
    });
  },
};
