import type { LLMProviderId, ProviderAdapter } from './types';
import { anthropicAdapter } from './anthropic';
import { geminiAdapter } from './gemini';
import { openaiAdapter } from './openai';
import { xaiAdapter } from './xai';

export const PROVIDER_ADAPTERS: Record<LLMProviderId, ProviderAdapter> = {
  anthropic: anthropicAdapter,
  openai: openaiAdapter,
  gemini: geminiAdapter,
  xai: xaiAdapter,
};

export function getProviderAdapter(id: LLMProviderId): ProviderAdapter {
  return PROVIDER_ADAPTERS[id];
}

export { FALLBACK_MODELS, LLM_PROVIDER_IDS, PROVIDER_META, EMBEDDING_MODELS } from './models.config';
export { checkServerGeminiStatus } from './gemini';
