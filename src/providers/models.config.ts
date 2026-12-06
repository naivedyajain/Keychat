import type { KeyProviderId, LLMProviderId, ModelInfo } from '../types';

export interface ProviderMeta {
  id: KeyProviderId;
  name: string;
  shortName: string;
  tagline: string;
  keyLabel: string;
  keyPlaceholder: string;
  consoleUrl: string;
  consoleLabel: string;
  isLLM: boolean;
}

export const PROVIDER_META: Record<KeyProviderId, ProviderMeta> = {
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    shortName: 'Anthropic',
    tagline: 'Claude Sonnet, Claude Opus, Claude Haiku',
    keyLabel: 'Anthropic API key',
    keyPlaceholder: 'sk-ant-api03-...',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    consoleLabel: 'Manage keys in Anthropic Console',
    isLLM: true,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    shortName: 'OpenAI',
    tagline: 'GPT-4o, GPT-4.1, o3-mini',
    keyLabel: 'OpenAI API key',
    keyPlaceholder: 'sk-proj-...',
    consoleUrl: 'https://platform.openai.com/api-keys',
    consoleLabel: 'Get an OpenAI key',
    isLLM: true,
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    tagline: 'Gemini 4 Hydrogen, Gemini 2.5 Flash, Gemini 2.5 Pro',
    keyLabel: 'Google AI Studio key',
    keyPlaceholder: 'AIzaSy...',
    consoleUrl: 'https://aistudio.google.com/apikey',
    consoleLabel: 'Get a Google AI Studio key',
    isLLM: true,
  },
  xai: {
    id: 'xai',
    name: 'xAI Grok',
    shortName: 'xAI',
    tagline: 'Grok 3, Grok 3 Mini',
    keyLabel: 'xAI API key',
    keyPlaceholder: 'xai-...',
    consoleUrl: 'https://console.x.ai/',
    consoleLabel: 'Get a key in xAI Console',
    isLLM: true,
  },
  tavily: {
    id: 'tavily',
    name: 'Tavily Web Search',
    shortName: 'Tavily',
    tagline: 'Live web search grounding with URL citations',
    keyLabel: 'Tavily API key',
    keyPlaceholder: 'tvly-...',
    consoleUrl: 'https://app.tavily.com/home',
    consoleLabel: 'Get a Tavily API key',
    isLLM: false,
  },
};

export const LLM_PROVIDER_IDS: LLMProviderId[] = ['anthropic', 'openai', 'gemini', 'xai'];

/**
 * Small, easy-to-edit fallback model lists used only when a provider's
 * dynamic list-models endpoint returns no chat models or fails to fetch.
 */
export const FALLBACK_MODELS: Record<LLMProviderId, ModelInfo[]> = {
  anthropic: [
    { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', providerId: 'anthropic', supportsTools: true },
    { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet', providerId: 'anthropic', supportsTools: true },
    { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku', providerId: 'anthropic', supportsTools: true },
  ],
  openai: [
    { id: 'gpt-4o', name: 'GPT-4o', providerId: 'openai', supportsTools: true },
    { id: 'gpt-4o-mini', name: 'GPT-4o mini', providerId: 'openai', supportsTools: true },
    { id: 'gpt-4.1', name: 'GPT-4.1', providerId: 'openai', supportsTools: true },
    { id: 'o3-mini', name: 'o3-mini', providerId: 'openai', supportsTools: true },
  ],
  gemini: [
    { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', providerId: 'gemini', supportsTools: true },
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', providerId: 'gemini', supportsTools: true },
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', providerId: 'gemini', supportsTools: true },
    { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash-Lite', providerId: 'gemini', supportsTools: true },
  ],
  xai: [
    { id: 'grok-3', name: 'Grok 3', providerId: 'xai', supportsTools: true },
    { id: 'grok-3-mini', name: 'Grok 3 Mini', providerId: 'xai', supportsTools: true },
    { id: 'grok-2-latest', name: 'Grok 2', providerId: 'xai', supportsTools: true },
  ],
};

export const EMBEDDING_MODELS = {
  openai: 'text-embedding-3-small',
  gemini: 'gemini-embedding-2',
} as const;
