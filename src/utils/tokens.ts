export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString();
}

export function extractKeyMask(rawKey: string): { prefix: string; last4: string } {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) {
    return {
      prefix: trimmed.slice(0, 2),
      last4: trimmed.slice(-2),
    };
  }
  const dashIdx = trimmed.indexOf('-');
  let prefix = trimmed.slice(0, 4);
  if (dashIdx > 0 && dashIdx <= 6) {
    prefix = trimmed.slice(0, dashIdx + 1);
  }
  return {
    prefix,
    last4: trimmed.slice(-4),
  };
}

export function formatMaskedKey(prefix: string, last4: string): string {
  if (!prefix && !last4) return '';
  return `${prefix}…${last4}`;
}

export function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateShort(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) {
    return `today at ${formatTimeShort(ts)}`;
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
