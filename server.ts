import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { ImapFlow, type SearchObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import { registerGeminiRoutes } from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MAILBOXES = new Set(['INBOX', '[Gmail]/All Mail']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeAppPassword(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Strips regular spaces, hyphens, and invisible \xa0 non-breaking spaces copied from Google's screen
  return raw.replace(/[^A-Za-z0-9]/g, '');
}

function resolveImapCredentials(body: Record<string, unknown>): {
  email: string;
  password: string;
  source: 'session' | 'env';
} {
  const bodyEmail = typeof body.email === 'string' ? body.email.trim() : '';
  const bodyPw = sanitizeAppPassword(body.appPassword);

  if (bodyEmail && bodyPw) {
    return { email: bodyEmail, password: bodyPw, source: 'session' };
  }

  const envEmail = (process.env.GMAIL_USER || '').trim();
  const envPw = sanitizeAppPassword(process.env.GMAIL_APP_PASSWORD);
  if (envEmail && envPw) {
    return { email: envEmail, password: envPw, source: 'env' };
  }

  return {
    email: bodyEmail || envEmail,
    password: bodyPw || envPw,
    source: bodyEmail ? 'session' : 'env',
  };
}

function formatImapDiagnostic(err: unknown): { diagnostic: string; hint: string } {
  const obj = err as {
    responseText?: string;
    authenticationFailed?: boolean;
    code?: string;
    message?: string;
  };

  const rawParts = [obj?.responseText, obj?.message].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0
  );
  const raw = rawParts.join(' — ') || String(err || 'Unknown IMAP error');
  const lower = raw.toLowerCase();

  let hint = '';
  if (obj?.authenticationFailed || lower.includes('authenticationfailed') || lower.includes('invalid credentials')) {
    hint =
      'Verify that the 16-character App Password belongs to this exact Gmail account, 2-Step Verification is enabled, and the password was not revoked.';
  } else if (lower.includes('web browser') || lower.includes('imap') || lower.includes('disabled')) {
    hint =
      'Enable IMAP in Gmail: Settings → See all settings → Forwarding and POP/IMAP → Enable IMAP → Save Changes.';
  } else if (lower.includes('timeout') || lower.includes('etimedout') || lower.includes('econnrefused') || lower.includes('ssl') || lower.includes('tls')) {
    hint =
      'Could not reach imap.gmail.com:993 over SSL/TLS. Check network/firewall rules for port 993.';
  }

  return {
    diagnostic: `Gmail Diagnostic: ${raw}`,
    hint,
  };
}

function createGmailClient(email: string, password: string): ImapFlow {
  return new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: {
      user: email,
      pass: password,
    },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 25_000,
  });
}

function formatIsoDate(val: Date | string | undefined): string {
  if (!val) return new Date().toISOString();
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function stripHtmlBasic(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildImapSearchQuery(rawQuery: string): {
  criteria: SearchObject | null;
  textFilter: string;
} {
  const q = rawQuery.trim();
  if (!q || q.toLowerCase() === 'all' || q.toLowerCase() === 'latest' || q.toLowerCase() === 'recent') {
    return { criteria: null, textFilter: '' };
  }

  const criteria: SearchObject = {};
  const leftover: string[] = [];

  const tokens = q.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  for (const token of tokens) {
    const clean = token.replace(/^"|"$/g, '');
    const lower = clean.toLowerCase();
    if (lower === 'is:unread' || lower === 'unread') {
      criteria.seen = false;
    } else if (lower === 'is:read') {
      criteria.seen = true;
    } else if (lower.startsWith('from:')) {
      const val = clean.slice(5).trim();
      if (val) criteria.from = val;
    } else if (lower.startsWith('to:')) {
      const val = clean.slice(3).trim();
      if (val) criteria.to = val;
    } else if (lower.startsWith('subject:')) {
      const val = clean.slice(8).trim();
      if (val) criteria.subject = val;
    } else if (lower.startsWith('newer_than:') || lower.startsWith('in:')) {
      // ignore Gmail-web-only operators cleanly
    } else if (clean) {
      leftover.push(clean);
    }
  }

  const textFilter = leftover.join(' ').trim();
  if (textFilter) {
    criteria.text = textFilter;
  }

  const hasAnyKey = Object.keys(criteria).length > 0;
  return { criteria: hasAnyKey ? criteria : null, textFilter };
}

async function selectReadableMailbox(client: ImapFlow): Promise<{
  mailbox: string;
  total: number;
  release: () => void;
}> {
  const inboxLock = await client.getMailboxLock('INBOX', { readOnly: true });
  const inboxTotal = client.mailbox ? client.mailbox.exists : 0;
  console.info(`[Gmail IMAP] selected INBOX (readonly), total=${inboxTotal}`);
  if (inboxTotal > 0) {
    return { mailbox: 'INBOX', total: inboxTotal, release: () => inboxLock.release() };
  }
  inboxLock.release();

  try {
    const allMailLock = await client.getMailboxLock('[Gmail]/All Mail', { readOnly: true });
    const allTotal = client.mailbox ? client.mailbox.exists : 0;
    console.info(`[Gmail IMAP] INBOX empty, selected [Gmail]/All Mail (readonly), total=${allTotal}`);
    return { mailbox: '[Gmail]/All Mail', total: allTotal, release: () => allMailLock.release() };
  } catch {
    return { mailbox: 'INBOX', total: 0, release: () => {} };
  }
}

function requireSameOriginHeader(req: Request, res: Response, next: NextFunction) {
  if (req.headers['x-requested-with'] !== 'KeyChat') {
    res.status(403).json({ ok: false, error: 'Missing required request header.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Server-side Gemini API routes (streaming chat, models, validation, embeddings)
  registerGeminiRoutes(app, requireSameOriginHeader);

  // Check if server env GMAIL_USER / GMAIL_APP_PASSWORD are set (never returns password)
  app.get('/api/gmail/env-status', (_req, res) => {
    const envEmail = (process.env.GMAIL_USER || '').trim();
    const envPw = sanitizeAppPassword(process.env.GMAIL_APP_PASSWORD);
    res.json({
      configured: Boolean(envEmail && envPw.length === 16),
      email: envEmail || null,
    });
  });

  // Test IMAP login & read-only INBOX select
  app.post('/api/gmail/test', requireSameOriginHeader, async (req, res) => {
    const { email, password } = resolveImapCredentials(req.body || {});
    console.info(`[Gmail IMAP] test requested (pw len=${password.length})`);

    if (!email || !EMAIL_REGEX.test(email)) {
      res.status(400).json({
        ok: false,
        error: 'Gmail Diagnostic: Enter a valid Gmail address.',
      });
      return;
    }

    if (password.length !== 16) {
      res.status(400).json({
        ok: false,
        error: `Gmail Diagnostic: Cleaned App Password length is ${password.length}, expected 16 characters.`,
        hint: 'Paste a 16-character Google App Password (Google Account → Security → 2-Step Verification → App passwords), not your regular Gmail password.',
      });
      return;
    }

    const client = createGmailClient(email, password);
    try {
      console.info('[Gmail IMAP] connecting to imap.gmail.com:993...');
      await client.connect();
      console.info('[Gmail IMAP] login succeeded');

      const { mailbox, total, release } = await selectReadableMailbox(client);
      release();
      await client.logout();

      res.json({
        ok: true,
        email,
        mailbox,
        totalMessages: total,
      });
    } catch (err) {
      const { diagnostic, hint } = formatImapDiagnostic(err);
      console.warn(`[Gmail IMAP] test failed: ${diagnostic}`);
      try {
        client.close();
      } catch {
        // ignore
      }
      res.status(401).json({ ok: false, error: diagnostic, hint });
    }
  });

  // Search / list recent emails (strictly read-only, BODY.PEEK[], no SEARCH ALL)
  app.post('/api/gmail/search', requireSameOriginHeader, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const { email, password } = resolveImapCredentials(body);
    const query = typeof body.query === 'string' ? body.query.slice(0, 300) : '';
    const maxResults = Math.max(
      1,
      Math.min(20, typeof body.maxResults === 'number' ? Math.floor(body.maxResults) : 10)
    );

    if (!email || !EMAIL_REGEX.test(email) || password.length !== 16) {
      res.status(400).json({
        ok: false,
        error: `Gmail Diagnostic: Invalid credentials (cleaned password length=${password.length}, expected 16).`,
      });
      return;
    }

    const client = createGmailClient(email, password);
    try {
      console.info(`[Gmail IMAP] connecting for search (pw len=${password.length})...`);
      await client.connect();
      console.info('[Gmail IMAP] login succeeded');

      const { mailbox, total, release } = await selectReadableMailbox(client);
      if (total === 0) {
        release();
        await client.logout();
        res.json({ ok: true, mailbox, messages: [] });
        return;
      }

      const messages: Array<{
        id: string;
        uid: number;
        mailbox: string;
        from: string;
        subject: string;
        date: string;
        snippet: string;
      }> = [];

      try {
        const { criteria } = buildImapSearchQuery(query);

        if (!criteria) {
          // Per runbook: NEVER call SEARCH ALL — fetch newest sequence range directly with BODY.PEEK[]
          const start = Math.max(1, total - maxResults + 1);
          const range = `${start}:${total}`;
          console.info(`[Gmail IMAP] fetching latest sequence range ${range}`);

          for await (const msg of client.fetch(range, {
            uid: true,
            envelope: true,
            source: true,
          })) {
            const parsed = msg.source ? await simpleParser(msg.source) : null;
            const rawText =
              parsed?.text?.trim() ||
              (typeof parsed?.html === 'string' ? stripHtmlBasic(parsed.html) : '') ||
              '';
            const snippet = rawText.replace(/\s+/g, ' ').slice(0, 1000);
            const fromAddr =
              parsed?.from?.text ||
              msg.envelope?.from?.[0]?.address ||
              'Unknown sender';

            messages.push({
              id: `${mailbox}::${msg.uid}`,
              uid: msg.uid,
              mailbox,
              from: fromAddr,
              subject: parsed?.subject || msg.envelope?.subject || '(No subject)',
              date: formatIsoDate(parsed?.date || msg.envelope?.date),
              snippet,
            });
          }
        } else {
          // Targeted IMAP search, taking only the newest `maxResults` UIDs
          const matchedUids = await client.search(criteria, { uid: true });
          const uidList = Array.isArray(matchedUids) ? matchedUids : [];
          const recentUids = uidList.slice(-maxResults);
          console.info(
            `[Gmail IMAP] search matched ${uidList.length} message(s), fetching newest ${recentUids.length}`
          );

          if (recentUids.length > 0) {
            for await (const msg of client.fetch(
              recentUids,
              { uid: true, envelope: true, source: true },
              { uid: true }
            )) {
              const parsed = msg.source ? await simpleParser(msg.source) : null;
              const rawText =
                parsed?.text?.trim() ||
                (typeof parsed?.html === 'string' ? stripHtmlBasic(parsed.html) : '') ||
                '';
              const snippet = rawText.replace(/\s+/g, ' ').slice(0, 1000);
              const fromAddr =
                parsed?.from?.text ||
                msg.envelope?.from?.[0]?.address ||
                'Unknown sender';

              messages.push({
                id: `${mailbox}::${msg.uid}`,
                uid: msg.uid,
                mailbox,
                from: fromAddr,
                subject: parsed?.subject || msg.envelope?.subject || '(No subject)',
                date: formatIsoDate(parsed?.date || msg.envelope?.date),
                snippet,
              });
            }
          }
        }
      } finally {
        release();
      }

      await client.logout();

      // Newest first
      messages.reverse();
      console.info(`[Gmail IMAP] returning ${messages.length} message(s)`);
      res.json({ ok: true, mailbox, messages });
    } catch (err) {
      const { diagnostic, hint } = formatImapDiagnostic(err);
      console.warn(`[Gmail IMAP] search failed: ${diagnostic}`);
      try {
        client.close();
      } catch {
        // ignore
      }
      res.status(502).json({ ok: false, error: diagnostic, hint });
    }
  });

  // Read single email by message_id ("INBOX::12345" or numeric UID), strictly read-only BODY.PEEK[]
  app.post('/api/gmail/read', requireSameOriginHeader, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const { email, password } = resolveImapCredentials(body);
    const rawMessageId = typeof body.messageId === 'string' ? body.messageId.trim() : '';

    if (!email || !EMAIL_REGEX.test(email) || password.length !== 16) {
      res.status(400).json({
        ok: false,
        error: `Gmail Diagnostic: Invalid credentials (cleaned password length=${password.length}, expected 16).`,
      });
      return;
    }

    let mailbox = 'INBOX';
    let uidStr = rawMessageId;
    if (rawMessageId.includes('::')) {
      const [mb, uid] = rawMessageId.split('::');
      if (ALLOWED_MAILBOXES.has(mb)) {
        mailbox = mb;
      }
      uidStr = uid || '';
    }

    const uidNum = Number(uidStr);
    if (!Number.isInteger(uidNum) || uidNum <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid Gmail message ID.' });
      return;
    }

    const client = createGmailClient(email, password);
    try {
      await client.connect();
      const lock = await client.getMailboxLock(mailbox, { readOnly: true });
      let resultMessage: {
        id: string;
        from: string;
        to: string;
        subject: string;
        date: string;
        body: string;
      } | null = null;

      try {
        const fetched = await client.fetchOne(
          String(uidNum),
          { uid: true, envelope: true, source: true },
          { uid: true }
        );

        if (fetched && fetched.source) {
          const parsed = await simpleParser(fetched.source);
          let textBody =
            parsed.text?.trim() ||
            (typeof parsed.html === 'string' ? stripHtmlBasic(parsed.html) : '') ||
            '';
          if (textBody.length > 8000) {
            textBody = `${textBody.slice(0, 8000)}\n\n[Truncated at 8,000 characters]`;
          }
          const toText = Array.isArray(parsed.to)
            ? parsed.to.map((a) => a.text).join(', ')
            : parsed.to?.text || '';

          resultMessage = {
            id: `${mailbox}::${uidNum}`,
            from: parsed.from?.text || fetched.envelope?.from?.[0]?.address || 'Unknown sender',
            to: toText,
            subject: parsed.subject || fetched.envelope?.subject || '(No subject)',
            date: formatIsoDate(parsed.date || fetched.envelope?.date),
            body: textBody,
          };
        }
      } finally {
        lock.release();
      }

      await client.logout();

      if (!resultMessage) {
        res.status(404).json({ ok: false, error: 'Gmail message not found.' });
        return;
      }

      res.json({ ok: true, message: resultMessage });
    } catch (err) {
      const { diagnostic, hint } = formatImapDiagnostic(err);
      console.warn(`[Gmail IMAP] read failed: ${diagnostic}`);
      try {
        client.close();
      } catch {
        // ignore
      }
      res.status(502).json({ ok: false, error: diagnostic, hint });
    }
  });

  // Mount Vite in dev, or serve static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.info(`KeyChat server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
