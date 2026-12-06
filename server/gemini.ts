import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
  type Schema,
} from '@google/genai';

interface IncomingContentBlock {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  toolUseId?: string;
  content?: string;
  isError?: boolean;
}

interface IncomingNeutralMessage {
  role: 'user' | 'assistant' | 'tool';
  content: IncomingContentBlock[];
}

interface IncomingToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description?: string; enum?: string[] }>;
    required?: string[];
  };
}

interface ModelInfoOut {
  id: string;
  name: string;
  providerId: 'gemini';
  supportsTools: boolean;
  contextWindow?: number;
}

const EXCLUDE_GEMINI_PATTERNS = [
  'embedding',
  'aqa',
  'imagen',
  'veo',
  'tts',
  'robotics',
  'lyria',
  'bisheng',
  'learnlm',
  'gemini-1.0',
  'gemini-1.5',
  'gemini-2.0',
];

const PREFERRED_MODEL_ORDER = [
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3.1-flash-lite',
];

const FALLBACK_GEMINI_MODELS: ModelInfoOut[] = [
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', providerId: 'gemini', supportsTools: true },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', providerId: 'gemini', supportsTools: true },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', providerId: 'gemini', supportsTools: true },
  { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash-Lite', providerId: 'gemini', supportsTools: true },
];

const DEFAULT_EMBEDDING_CANDIDATES = ['gemini-embedding-2', 'gemini-embedding-001'];

function resolveGeminiApiKey(req: Request): string {
  const headerVal = req.headers['x-gemini-api-key'];
  const userKey =
    typeof headerVal === 'string'
      ? headerVal.trim()
      : Array.isArray(headerVal) && typeof headerVal[0] === 'string'
      ? headerVal[0].trim()
      : '';
  if (userKey) return userKey;
  return (process.env.GEMINI_API_KEY || '').trim();
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const obj = err as {
    status?: number;
    code?: number | string;
    message?: string;
    error?: { code?: number; message?: string; status?: string };
  };

  let status = 500;
  if (typeof obj?.status === 'number' && obj.status >= 400 && obj.status < 600) {
    status = obj.status;
  } else if (typeof obj?.code === 'number' && obj.code >= 400 && obj.code < 600) {
    status = obj.code;
  } else if (typeof obj?.error?.code === 'number' && obj.error.code >= 400 && obj.error.code < 600) {
    status = obj.error.code;
  }

  let message =
    obj?.error?.message ||
    (typeof obj?.message === 'string' ? obj.message : '') ||
    'Gemini request failed.';

  // Some SDK errors wrap a JSON payload inside message
  if (message.startsWith('{') && message.includes('"error"')) {
    try {
      const parsed = JSON.parse(message) as { error?: { code?: number; message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
      if (typeof parsed.error?.code === 'number' && status === 500) {
        status = parsed.error.code;
      }
    } catch {
      // keep raw message
    }
  }

  // Infer HTTP status from common text patterns when SDK doesn't attach numeric status
  const lower = message.toLowerCase();
  if (status === 500) {
    if (lower.includes('api key not valid') || lower.includes('api_key_invalid') || lower.includes('unauthenticated')) {
      status = 401;
    } else if (lower.includes('permission_denied') || lower.includes('forbidden')) {
      status = 403;
    } else if (lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate limit')) {
      status = 429;
    } else if (lower.includes('not found') || lower.includes('404')) {
      status = 404;
    } else if (lower.includes('invalid_argument') || lower.includes('bad request')) {
      status = 400;
    }
  }

  // Redact any accidental API key echo
  const safeMessage = message.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[redacted]');
  return { status, message: safeMessage };
}

function mapSchemaType(rawType: string): Type {
  switch (rawType.toUpperCase()) {
    case 'STRING':
      return Type.STRING;
    case 'NUMBER':
      return Type.NUMBER;
    case 'INTEGER':
      return Type.INTEGER;
    case 'BOOLEAN':
      return Type.BOOLEAN;
    case 'ARRAY':
      return Type.ARRAY;
    case 'OBJECT':
      return Type.OBJECT;
    default:
      return Type.STRING;
  }
}

function translateMessagesToContents(messages: IncomingNeutralMessage[]): Content[] {
  const out: Content[] = [];

  for (const msg of messages) {
    if (!msg || !Array.isArray(msg.content)) continue;
    const role: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';
    const parts: Part[] = [];

    for (const block of msg.content) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
        parts.push({ text: block.text });
      } else if (block.type === 'tool_use' && typeof block.name === 'string' && block.name) {
        parts.push({
          functionCall: {
            id: typeof block.id === 'string' ? block.id : undefined,
            name: block.name,
            args: block.input && typeof block.input === 'object' ? block.input : {},
          },
        });
      } else if (block.type === 'tool_result' && typeof block.name === 'string' && block.name) {
        parts.push({
          functionResponse: {
            id: typeof block.toolUseId === 'string' ? block.toolUseId : undefined,
            name: block.name,
            response: {
              result: typeof block.content === 'string' ? block.content : '',
            },
          },
        });
      }
    }

    if (parts.length === 0) continue;

    const prev = out[out.length - 1];
    if (prev && prev.role === role && Array.isArray(prev.parts)) {
      prev.parts.push(...parts);
    } else {
      out.push({ role, parts });
    }
  }

  return out;
}

function translateTools(tools: IncomingToolSpec[]): FunctionDeclaration[] {
  return tools
    .filter((t) => t && typeof t.name === 'string' && t.name.trim().length > 0)
    .map<FunctionDeclaration>((t) => {
      const properties: Record<string, Schema> = {};
      if (t.parameters?.properties && typeof t.parameters.properties === 'object') {
        for (const [key, prop] of Object.entries(t.parameters.properties)) {
          if (!prop || typeof prop !== 'object') continue;
          properties[key] = {
            type: mapSchemaType(String(prop.type || 'string')),
            description: typeof prop.description === 'string' ? prop.description : undefined,
            enum: Array.isArray(prop.enum) ? prop.enum : undefined,
          };
        }
      }

      return {
        name: t.name,
        description: typeof t.description === 'string' ? t.description : '',
        parameters: {
          type: Type.OBJECT,
          properties,
          required: Array.isArray(t.parameters?.required) ? t.parameters.required : undefined,
        },
      };
    });
}

export function registerGeminiRoutes(
  app: Express,
  requireSameOriginHeader: (req: Request, res: Response, next: NextFunction) => void
): void {
  // Public status check: never exposes the key itself
  app.get('/api/gemini/status', (_req, res) => {
    const serverKeyAvailable = Boolean((process.env.GEMINI_API_KEY || '').trim());
    res.json({ serverKeyAvailable });
  });

  // Validate a Gemini API key (user-provided via header or server env key)
  app.post('/api/gemini/validate', requireSameOriginHeader, async (req, res) => {
    const apiKey = resolveGeminiApiKey(req);
    if (!apiKey) {
      res.status(401).json({
        ok: false,
        error: 'No Gemini API key is configured.',
      });
      return;
    }

    try {
      const ai = createGeminiClient(apiKey);
      const pager = await ai.models.list({ config: { pageSize: 5 } });
      // Accessing the page confirms the API call succeeded
      void pager.page;
      res.json({ ok: true });
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      res.status(status).json({ ok: false, error: message });
    }
  });

  // List available generateContent Gemini models
  app.post('/api/gemini/models', requireSameOriginHeader, async (req, res) => {
    const apiKey = resolveGeminiApiKey(req);
    if (!apiKey) {
      res.status(401).json({ ok: false, error: 'No Gemini API key is configured.' });
      return;
    }

    try {
      const ai = createGeminiClient(apiKey);
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const rawModels = Array.isArray(pager.page) ? pager.page : [];

      const filtered: ModelInfoOut[] = [];
      for (const m of rawModels) {
        const name = typeof m.name === 'string' ? m.name : '';
        const id = name.replace(/^models\//, '');
        if (!id) continue;

        const actions = Array.isArray(m.supportedActions) ? m.supportedActions : [];
        if (actions.length > 0 && !actions.includes('generateContent')) continue;

        const lower = id.toLowerCase();
        if (!lower.includes('gemini')) continue;
        if (lower === 'gemini-pro' || lower === 'gemini-pro-vision') continue;
        if (EXCLUDE_GEMINI_PATTERNS.some((p) => lower.includes(p))) continue;

        filtered.push({
          id,
          name: m.displayName || id,
          providerId: 'gemini',
          supportsTools: !lower.includes('gemma'),
          contextWindow: typeof m.inputTokenLimit === 'number' ? m.inputTokenLimit : undefined,
        });
      }

      // Sort preferred active models to the top
      filtered.sort((a, b) => {
        const aiIdx = PREFERRED_MODEL_ORDER.indexOf(a.id);
        const biIdx = PREFERRED_MODEL_ORDER.indexOf(b.id);
        if (aiIdx !== -1 && biIdx !== -1) return aiIdx - biIdx;
        if (aiIdx !== -1) return -1;
        if (biIdx !== -1) return 1;
        return 0;
      });

      const models = filtered.length > 0 ? filtered.slice(0, 25) : FALLBACK_GEMINI_MODELS;
      res.json({ ok: true, models });
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      res.status(status).json({
        ok: false,
        error: message,
        models: FALLBACK_GEMINI_MODELS,
      });
    }
  });

  // Streaming chat completion with function calling over SSE
  app.post('/api/gemini/stream', requireSameOriginHeader, async (req, res) => {
    const apiKey = resolveGeminiApiKey(req);
    if (!apiKey) {
      res.status(401).json({ error: 'No Gemini API key is configured.' });
      return;
    }

    const body = (req.body || {}) as {
      model?: unknown;
      system?: unknown;
      messages?: unknown;
      tools?: unknown;
    };

    const model = typeof body.model === 'string' ? body.model.trim() : '';
    if (!model || model.length > 120) {
      res.status(400).json({ error: 'Invalid or missing Gemini model ID.' });
      return;
    }

    if (!Array.isArray(body.messages)) {
      res.status(400).json({ error: 'Invalid messages payload.' });
      return;
    }

    const contents = translateMessagesToContents(body.messages as IncomingNeutralMessage[]);
    if (contents.length === 0) {
      res.status(400).json({ error: 'Conversation has no readable content.' });
      return;
    }

    const systemInstruction =
      typeof body.system === 'string' && body.system.trim().length > 0
        ? body.system
        : undefined;

    const toolSpecs = Array.isArray(body.tools) ? (body.tools as IncomingToolSpec[]) : [];
    const functionDeclarations = toolSpecs.length > 0 ? translateTools(toolSpecs) : [];

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const ai = createGeminiClient(apiKey);
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
          tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
        },
      });

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const writeEvent = (payload: Record<string, unknown>) => {
        if (!clientClosed && !res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      };

      for await (const chunk of stream) {
        if (clientClosed) break;

        if (chunk.usageMetadata) {
          writeEvent({
            type: 'usage',
            inputTokens: chunk.usageMetadata.promptTokenCount,
            outputTokens: chunk.usageMetadata.candidatesTokenCount,
          });
        }

        const parts = chunk.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
          if (clientClosed) break;
          const isThought = Boolean((part as { thought?: boolean }).thought);
          if (typeof part.text === 'string' && part.text.length > 0 && !isThought) {
            writeEvent({ type: 'text_delta', text: part.text });
          }
          if (part.functionCall?.name) {
            writeEvent({
              type: 'tool_call',
              id: part.functionCall.id || crypto.randomUUID(),
              name: part.functionCall.name,
              input: (part.functionCall.args as Record<string, unknown>) ?? {},
            });
          }
        }
      }

      if (!clientClosed && !res.writableEnded) {
        writeEvent({ type: 'done' });
        res.end();
      }
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      } else if (!clientClosed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', status, message })}\n\n`);
        res.end();
      }
    }
  });

  // Document & query embeddings via @google/genai
  app.post('/api/gemini/embed', requireSameOriginHeader, async (req, res) => {
    const apiKey = resolveGeminiApiKey(req);
    if (!apiKey) {
      res.status(401).json({ ok: false, error: 'No Gemini API key is configured.' });
      return;
    }

    const body = (req.body || {}) as {
      texts?: unknown;
      model?: unknown;
    };

    if (!Array.isArray(body.texts) || body.texts.length === 0 || body.texts.length > 100) {
      res.status(400).json({ ok: false, error: 'texts must be an array of 1 to 100 strings.' });
      return;
    }

    const texts = body.texts.map((t) => (typeof t === 'string' ? t : String(t ?? '')));
    const requestedModel =
      typeof body.model === 'string' && body.model.trim().length > 0 ? body.model.trim() : null;

    const candidates = Array.from(
      new Set(
        [requestedModel, ...DEFAULT_EMBEDDING_CANDIDATES].filter((m): m is string => Boolean(m))
      )
    );

    const ai = createGeminiClient(apiKey);
    let lastStatus = 500;
    let lastMessage = 'Gemini embeddings failed.';

    for (const model of candidates) {
      try {
        const result = await ai.models.embedContent({
          model,
          contents: texts,
        });

        const vectors = (result.embeddings || [])
          .map((e) => e.values)
          .filter((v): v is number[] => Array.isArray(v) && v.length > 0);

        if (vectors.length === texts.length) {
          res.json({ ok: true, model, vectors });
          return;
        }

        lastStatus = 500;
        lastMessage = 'Gemini returned an unexpected number of embeddings.';
      } catch (err) {
        const { status, message } = extractGeminiError(err);
        lastStatus = status;
        lastMessage = message;
        if (status === 401 || status === 403 || status === 429) {
          break;
        }
      }
    }

    res.status(lastStatus).json({ ok: false, error: lastMessage });
  });
}
