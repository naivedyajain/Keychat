import type { ErrorCode, KeyProviderId, NormalizedError } from '../types';

/**
 * Strips anything that resembles an API key or bearer token from error strings
 * so keys are never exposed in logs, banners, or exports.
 */
export function redactSecrets(input: string): string {
  return input
    .replace(/sk-[a-zA-Z0-9_-]{8,}/g, '[redacted-key]')
    .replace(/AIza[a-zA-Z0-9_-]{10,}/g, '[redacted-key]')
    .replace(/xai-[a-zA-Z0-9_-]{8,}/g, '[redacted-key]')
    .replace(/tvly-[a-zA-Z0-9_-]{8,}/g, '[redacted-key]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [redacted]');
}

export function normalizeHttpError(
  status: number,
  rawBody: string,
  providerId?: KeyProviderId
): NormalizedError {
  const safeBody = redactSecrets(rawBody || '').slice(0, 400);
  const lower = safeBody.toLowerCase();

  let extractedMessage = '';
  try {
    const parsed = JSON.parse(rawBody);
    extractedMessage =
      parsed?.error?.message ||
      parsed?.message ||
      parsed?.detail ||
      (typeof parsed?.error === 'string' ? parsed.error : '');
  } catch {
    extractedMessage = safeBody;
  }
  const cleanDetail = redactSecrets(String(extractedMessage || '')).trim();

  if (
    status === 401 ||
    (status === 400 &&
      (lower.includes('api key not valid') ||
        lower.includes('invalid api key') ||
        lower.includes('invalid_api_key'))) ||
    (status === 403 &&
      (lower.includes('api key') ||
        lower.includes('authentication') ||
        lower.includes('unauthorized')))
  ) {
    return {
      code: 'INVALID_KEY',
      status,
      providerId,
      message:
        cleanDetail ||
        'Your API key was rejected by the provider. Check or replace it in Settings.',
    };
  }

  if (
    lower.includes('insufficient_quota') ||
    lower.includes('credit balance') ||
    lower.includes('quota exceeded') ||
    lower.includes('billing') ||
    status === 402
  ) {
    return {
      code: 'QUOTA',
      status,
      providerId,
      message:
        cleanDetail ||
        'Your account quota or billing balance for this provider is exhausted.',
    };
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      code: 'RATE_LIMIT',
      status,
      providerId,
      message:
        cleanDetail ||
        'Rate limit reached for this provider. Wait a moment and retry, or switch models.',
    };
  }

  if (
    status === 404 ||
    lower.includes('model_not_found') ||
    lower.includes('does not exist') ||
    lower.includes('not found for api version')
  ) {
    return {
      code: 'MODEL_NOT_FOUND',
      status,
      providerId,
      message:
        cleanDetail ||
        'This model is unavailable for your key. Try switching to another model.',
    };
  }

  return {
    code: 'UNKNOWN',
    status,
    providerId,
    message: cleanDetail || `Request failed with status ${status}.`,
  };
}

export function normalizeNetworkError(
  err: unknown,
  providerId?: KeyProviderId
): NormalizedError {
  if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
    const existing = err as NormalizedError;
    return {
      ...existing,
      message: redactSecrets(existing.message),
    };
  }

  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();

  if (
    err instanceof TypeError ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('cors')
  ) {
    return {
      code: 'NETWORK_OR_CORS',
      providerId,
      message:
        'This provider blocked a direct browser request, or the network is unreachable. Check your connection or try another provider.',
    };
  }

  return {
    code: 'UNKNOWN',
    providerId,
    message: redactSecrets(rawMsg) || 'An unexpected error occurred.',
  };
}

export function errorHeadline(code: ErrorCode): string {
  switch (code) {
    case 'INVALID_KEY':
      return 'Invalid API key';
    case 'RATE_LIMIT':
      return 'Rate limit reached';
    case 'QUOTA':
      return 'Quota exhausted';
    case 'MODEL_NOT_FOUND':
      return 'Model unavailable';
    case 'NETWORK_OR_CORS':
      return 'Direct browser request blocked';
    default:
      return 'Request failed';
  }
}

export function getErrorMessage(
  err: unknown,
  fallback = 'An unexpected error occurred.'
): string {
  if (err instanceof Error && err.message) {
    return redactSecrets(err.message);
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message || '').trim();
    if (msg) return redactSecrets(msg);
  }
  if (typeof err === 'string' && err.trim()) {
    return redactSecrets(err.trim());
  }
  return fallback;
}
