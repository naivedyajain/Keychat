export type LLMProviderId = 'anthropic' | 'openai' | 'gemini' | 'xai';
export type KeyProviderId = LLMProviderId | 'tavily';
export type EmbeddingProviderId = 'openai' | 'gemini';
export type ThemePreference = 'system' | 'light' | 'dark';
export type AppView = 'chat' | 'documents' | 'settings';
export type SettingsTab = 'keys' | 'gmail' | 'data';

export type ErrorCode =
  | 'INVALID_KEY'
  | 'RATE_LIMIT'
  | 'QUOTA'
  | 'MODEL_NOT_FOUND'
  | 'NETWORK_OR_CORS'
  | 'UNKNOWN';

export interface NormalizedError {
  code: ErrorCode;
  message: string;
  providerId?: KeyProviderId;
  status?: number;
}

export interface ModelInfo {
  id: string;
  name: string;
  providerId: LLMProviderId;
  supportsTools: boolean;
  contextWindow?: number;
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | {
      type: 'tool_use';
      id: string;
      name: string;
      input: Record<string, unknown>;
    }
  | {
      type: 'tool_result';
      toolUseId: string;
      name: string;
      content: string;
      isError?: boolean;
    };

export interface NeutralMessage {
  role: 'user' | 'assistant' | 'tool';
  content: ContentBlock[];
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<
      string,
      {
        type: string;
        description: string;
        default?: unknown;
      }
    >;
    required: string[];
  };
}

export type StreamEvent =
  | { type: 'text_delta'; text: string }
  | {
      type: 'tool_call';
      id: string;
      name: string;
      input: Record<string, unknown>;
    }
  | { type: 'usage'; inputTokens?: number; outputTokens?: number }
  | { type: 'done' }
  | { type: 'error'; error: NormalizedError };

export interface ProviderAdapter {
  id: LLMProviderId;
  listModels(key: string): Promise<ModelInfo[]>;
  validateKey(key: string): Promise<{ ok: boolean; error?: string; code?: ErrorCode }>;
  stream(req: {
    key: string;
    model: string;
    system?: string;
    messages: NeutralMessage[];
    tools?: ToolSpec[];
    signal: AbortSignal;
  }): AsyncIterable<StreamEvent>;
}

export interface ChatToggles {
  web: boolean;
  docs: boolean;
  gmail: boolean;
}

export interface ChatRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  modelId: string;
  providerId: LLMProviderId;
  toggles: ChatToggles;
  docFilter: string[];
  gmailNoticeShown?: boolean;
}

export interface Citation {
  id: string;
  type: 'document' | 'web' | 'gmail';
  title: string;
  url?: string;
  docId?: string;
  page?: number;
  snippet?: string;
  messageId?: string;
}

export interface ToolStepRecord {
  id: string;
  toolName: 'web_search' | 'search_documents' | 'gmail_search' | 'gmail_read';
  label: string;
  input: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  summary?: string;
  resultPreview?: string;
  citations?: Citation[];
  startedAt: number;
  finishedAt?: number;
}

export interface MessageRecord {
  id: string;
  chatId: string;
  role: 'user' | 'assistant' | 'tool';
  content: ContentBlock[];
  modelId?: string;
  providerId?: LLMProviderId;
  usage?: { in: number; out: number };
  citations?: Citation[];
  toolSteps?: ToolStepRecord[];
  toolsUsed?: Array<'web' | 'docs' | 'gmail'>;
  createdAt: number;
  error?: NormalizedError;
}

export type DocumentStatus = 'parsing' | 'embedding' | 'ready' | 'failed';

export interface DocumentRecord {
  id: string;
  name: string;
  type: 'pdf' | 'docx' | 'txt' | 'md';
  size: number;
  status: DocumentStatus;
  progress: number; // 0-100
  pageCount: number;
  chunkCount: number;
  embeddingProvider: EmbeddingProviderId;
  embeddingModel: string;
  errorMessage?: string;
  createdAt: number;
}

export interface ChunkRecord {
  id: string;
  docId: string;
  docName: string;
  text: string;
  page: number;
  vector: Float32Array;
}

export type KeyStatus = 'not_set' | 'valid' | 'invalid';

export interface KeyRecord {
  providerId: KeyProviderId;
  /** Plain value when encrypted=false, or base64 ciphertext when encrypted=true */
  value: string;
  /** Base64 AES-GCM IV when encrypted=true */
  iv?: string;
  prefix: string;
  last4: string;
  status: KeyStatus;
  encrypted: boolean;
  verifiedAt?: number;
  lastError?: string;
}

export interface KeyMetadata {
  providerId: KeyProviderId;
  masked: string;
  status: KeyStatus;
  encrypted: boolean;
  verifiedAt?: number;
  lastError?: string;
}

export interface AppSettings {
  id: 'app';
  theme: ThemePreference;
  lastModel?: { providerId: LLMProviderId; modelId: string };
  embeddingProvider?: EmbeddingProviderId;
  passphraseEnabled: boolean;
  passphraseSalt?: string;
  passphraseVerifier?: string;
  passphraseVerifierIv?: string;
  firstRunDismissed: boolean;
  googleClientIdOverride?: string;
}
