export interface GmailMessageSummary {
  id: string;
  uid: number;
  mailbox: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export interface GmailFullMessage {
  id: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  body: string;
}

export interface GmailImapTestResult {
  ok: boolean;
  email?: string;
  mailbox?: string;
  totalMessages?: number;
  error?: string;
  hint?: string;
}

/**
 * Strips spaces, hyphens, and invisible \xa0 non-breaking spaces copied from
 * Google's App Password screen.
 */
export function sanitizeGmailAppPassword(raw: string): string {
  return (raw || '').replace(/[^A-Za-z0-9]/g, '');
}

/** Session-only in-memory credentials (never persisted to localStorage or IndexedDB). */
let sessionCredentials: { email: string; appPassword: string } | null = null;
let usingServerEnvCredentials = false;

/** Ephemeral in-memory cache of read messages; wiped completely on Disconnect. */
const messageBodyCache = new Map<string, GmailFullMessage>();

export function clearGmailCache(): void {
  messageBodyCache.clear();
}

export function clearGmailSession(): void {
  sessionCredentials = null;
  usingServerEnvCredentials = false;
  messageBodyCache.clear();
}

export function isGmailSessionConfigured(): boolean {
  return Boolean(sessionCredentials || usingServerEnvCredentials);
}

export async function checkGmailEnvStatus(): Promise<{
  configured: boolean;
  email: string | null;
}> {
  try {
    const res = await fetch('/api/gmail/env-status');
    if (!res.ok) return { configured: false, email: null };
    const data = (await res.json()) as { configured?: boolean; email?: string | null };
    if (data.configured) {
      usingServerEnvCredentials = true;
      return { configured: true, email: data.email ?? null };
    }
    return { configured: false, email: null };
  } catch {
    return { configured: false, email: null };
  }
}

export async function connectGmailImap(
  email: string,
  rawAppPassword: string
): Promise<GmailImapTestResult> {
  const trimmedEmail = email.trim();
  const cleanedPw = sanitizeGmailAppPassword(rawAppPassword);

  if (!trimmedEmail) {
    return {
      ok: false,
      error: 'Gmail Diagnostic: Enter your Gmail address.',
    };
  }

  if (cleanedPw.length !== 16) {
    return {
      ok: false,
      error: `Gmail Diagnostic: Cleaned App Password length is ${cleanedPw.length}, expected 16 characters.`,
      hint: 'Generate a 16-character App Password in Google Account → Security → 2-Step Verification → App passwords (do not use your regular Gmail password).',
    };
  }

  let res: Response;
  try {
    res = await fetch('/api/gmail/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'KeyChat',
      },
      body: JSON.stringify({
        email: trimmedEmail,
        appPassword: cleanedPw,
      }),
    });
  } catch {
    return {
      ok: false,
      error: 'Gmail Diagnostic: Could not reach the local IMAP bridge endpoint (/api/gmail/test).',
      hint: 'Make sure the KeyChat server is running.',
    };
  }

  const data = (await res.json().catch(() => ({}))) as GmailImapTestResult;
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      error: data.error || `Gmail Diagnostic: Connection failed (HTTP ${res.status}).`,
      hint: data.hint,
    };
  }

  sessionCredentials = { email: trimmedEmail, appPassword: cleanedPw };
  usingServerEnvCredentials = false;
  clearGmailCache();
  return data;
}

function getRequestAuthPayload(): Record<string, string> {
  if (sessionCredentials) {
    return {
      email: sessionCredentials.email,
      appPassword: sessionCredentials.appPassword,
    };
  }
  return {};
}

export async function gmailSearch(params: {
  query: string;
  maxResults?: number;
  signal?: AbortSignal;
}): Promise<GmailMessageSummary[]> {
  if (!isGmailSessionConfigured()) {
    throw new Error('GMAIL_NOT_CONNECTED');
  }

  const res = await fetch('/api/gmail/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'KeyChat',
    },
    body: JSON.stringify({
      ...getRequestAuthPayload(),
      query: params.query,
      maxResults: params.maxResults ?? 10,
    }),
    signal: params.signal,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messages?: GmailMessageSummary[];
    error?: string;
    hint?: string;
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Gmail search failed (${res.status}).`);
  }

  return data.messages || [];
}

export async function gmailRead(params: {
  messageId: string;
  signal?: AbortSignal;
}): Promise<GmailFullMessage> {
  if (!isGmailSessionConfigured()) {
    throw new Error('GMAIL_NOT_CONNECTED');
  }

  const cached = messageBodyCache.get(params.messageId);
  if (cached) return cached;

  const res = await fetch('/api/gmail/read', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'KeyChat',
    },
    body: JSON.stringify({
      ...getRequestAuthPayload(),
      messageId: params.messageId,
    }),
    signal: params.signal,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: GmailFullMessage;
    error?: string;
  };

  if (!res.ok || !data.ok || !data.message) {
    throw new Error(data.error || `Could not read Gmail message (${res.status}).`);
  }

  messageBodyCache.set(params.messageId, data.message);
  return data.message;
}
