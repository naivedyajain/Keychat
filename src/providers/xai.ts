import type { ModelInfo, ProviderAdapter } from './types';
import { FALLBACK_MODELS } from './models.config';
import { streamOpenAICompatible } from './openai';
import { normalizeHttpError, normalizeNetworkError } from '../utils/errors';

export const xaiAdapter: ProviderAdapter = {
  id: 'xai',

  async listModels(key: string): Promise<ModelInfo[]> {
    try {
      const res = await fetch('https://api.x.ai/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (!res.ok) return FALLBACK_MODELS.xai;
      const json = (await res.json()) as {
        data?: Array<{ id: string; created?: number }>;
      };
      const models = (json.data || [])
        .filter((m) => {
          const lower = m.id.toLowerCase();
          return !lower.includes('image') && !lower.includes('video') && !lower.includes('embed');
        })
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map<ModelInfo>((m) => ({
          id: m.id,
          name: m.id,
          providerId: 'xai',
          supportsTools: true,
        }));
      return models.length > 0 ? models : FALLBACK_MODELS.xai;
    } catch {
      return FALLBACK_MODELS.xai;
    }
  },

  async validateKey(key: string) {
    try {
      const res = await fetch('https://api.x.ai/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (res.ok) return { ok: true };
      const body = await res.text().catch(() => '');
      const err = normalizeHttpError(res.status, body, 'xai');
      return { ok: false, error: err.message, code: err.code };
    } catch (e) {
      const err = normalizeNetworkError(e, 'xai');
      return { ok: false, error: err.message, code: err.code };
    }
  },

  stream(req) {
    return streamOpenAICompatible({
      providerId: 'xai',
      baseUrl: 'https://api.x.ai/v1',
      ...req,
    });
  },
};
