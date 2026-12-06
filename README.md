# KeyChat — Browser-Only BYOK AI Workspace

KeyChat is a 100% browser-only, privacy-first AI chat application. Bring your own API keys for **Anthropic**, **OpenAI**, **Google Gemini**, and **xAI Grok**, switch models mid-conversation, and optionally ground responses with **local documents (PDF, DOCX, TXT, MD)**, **live web search (Tavily)**, and **read-only Gmail**.

## Architecture
- **Zero backend / zero proxy:** All LLM, embedding, Tavily, and Gmail requests are sent directly from your browser via `fetch`.
- **Local persistence:** Chats, messages, document metadata, and local embedding vectors are stored in IndexedDB (`keychat-local-db`).
- **Optional passphrase encryption:** Enable AES-GCM + PBKDF2 encryption in **Settings → API Keys** to encrypt stored keys with a session-only passphrase.

## Provider Direct-Browser (CORS) Compatibility
At build time, direct browser `fetch` requests are configured for:
- **Anthropic:** Supported via the required `anthropic-dangerous-direct-browser-access: true` header (`api.anthropic.com`).
- **OpenAI:** Supported directly from browsers (`api.openai.com`).
- **Google Gemini:** Supported directly from browsers using the `x-goog-api-key` header (`generativelanguage.googleapis.com`).
- **xAI Grok:** Uses the OpenAI-compatible API (`api.x.ai`); browser CORS behavior may vary by account or browser extensions.
- **Tavily:** Supported directly from browsers (`api.tavily.com`).
- **Gmail:** Supported via Google Identity Services token flow and `gmail.googleapis.com` (`gmail.readonly` scope only).

If any provider blocks direct browser requests due to CORS, KeyChat surfaces a clear error banner without routing traffic through a proxy.

## Gmail Setup
Set `VITE_GOOGLE_CLIENT_ID` in your `.env` (or enter a Google OAuth 2.0 Web Client ID in **Settings → Gmail**):
1. Create an OAuth 2.0 **Web application** Client ID in Google Cloud Console.
2. Enable the **Gmail API**.
3. Add your app origin to **Authorized JavaScript origins**.

## Known Risks & Limitations
- **Browser profile access:** Keys stored in IndexedDB are accessible to anyone with access to your browser profile and to any XSS bug. Enable passphrase encryption on shared devices.
- **Document storage limits:** Individual uploads are capped at 10 MB; large document libraries are bounded by browser memory and IndexedDB storage quota.
- **Gmail OAuth Testing mode:** Unverified Google OAuth apps remain in Google's "Testing" mode (limited to 100 test users with an unverified-app consent prompt) until verified by Google.
