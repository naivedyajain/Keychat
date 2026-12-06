import type { EmbeddingProviderId } from '../types';
import { EMBEDDING_MODELS } from '../providers/models.config';
import { normalizeHttpError, normalizeNetworkError } from '../utils/errors';

const BATCH_SIZE = 20;
const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let cachedGeminiEmbedModel: string | null = null;

async function embedOpenAIBatch(
  texts: string[],
  apiKey: string
): Promise<{ vectors: Float32Array[]; model: string }> {
  const model = EMBEDDING_MODELS.openai;
  let res: Response;
  try {
    res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        input: texts,
      }),
    });
  } catch (err) {
    const norm = normalizeNetworkError(err, 'openai');
    throw new Error(`OpenAI embeddings failed: ${norm.message}`);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const norm = normalizeHttpError(res.status, body, 'openai');
    throw new Error(`OpenAI embeddings failed: ${norm.message}`);
  }

  const json = (await res.json()) as {
    data: Array<{ index: number; embedding: number[] }>;
  };

  const sorted = [...json.data].sort((a, b) => a.index - b.index);
  return {
    model,
    vectors: sorted.map((d) => new Float32Array(d.embedding)),
  };
}

async function embedGeminiBatch(
  texts: string[],
  apiKey: string
): Promise<{ vectors: Float32Array[]; model: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'KeyChat',
  };
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    headers['X-Gemini-Api-Key'] = trimmedKey;
  }

  let res: Response;
  try {
    res = await fetch('/api/gemini/embed', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        texts,
        model: cachedGeminiEmbedModel || EMBEDDING_MODELS.gemini,
      }),
    });
  } catch (err) {
    const norm = normalizeNetworkError(err, 'gemini');
    throw new Error(`Gemini embeddings failed: ${norm.message}`);
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const norm = normalizeHttpError(res.status, errBody, 'gemini');
    throw new Error(`Gemini embeddings failed: ${norm.message}`);
  }

  const json = (await res.json()) as {
    ok?: boolean;
    model?: string;
    vectors?: number[][];
    error?: string;
  };

  if (!json.ok || !Array.isArray(json.vectors) || json.vectors.length !== texts.length) {
    throw new Error(json.error || 'Gemini embeddings returned an unexpected response.');
  }

  const usedModel = json.model || EMBEDDING_MODELS.gemini;
  cachedGeminiEmbedModel = usedModel;

  return {
    model: usedModel,
    vectors: json.vectors.map((v) => new Float32Array(v)),
  };
}

export async function embedTextsInBatches(params: {
  provider: EmbeddingProviderId;
  apiKey: string;
  texts: string[];
  onProgress?: (percent: number) => void;
}): Promise<{ vectors: Float32Array[]; model: string }> {
  const { provider, apiKey, texts, onProgress } = params;
  const allVectors: Float32Array[] = [];
  let usedModel: string = EMBEDDING_MODELS[provider];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const res =
      provider === 'openai'
        ? await embedOpenAIBatch(batch, apiKey)
        : await embedGeminiBatch(batch, apiKey);
    usedModel = res.model;
    allVectors.push(...res.vectors);

    const pct = Math.min(100, Math.round(((i + batch.length) / texts.length) * 100));
    onProgress?.(pct);
    await yieldFrame();
  }

  return { vectors: allVectors, model: usedModel };
}
