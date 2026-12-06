# Gmail IMAP — Diagnose & Fix Runbook

Gmail is the only capability failing. This runbook finds the REAL cause first
(one 6-line test), then gives the exact fix for whatever error you see. Don't let
the agent keep rewriting blindly — the error string is the answer.

---

## STEP A — Get the real error (do this first, outside the app)

Run this in a plain terminal (not inside the app), with the SAME account + app
password the app uses:

```python
import imaplib, re
USER = "youraccount@gmail.com"
PW   = "your app password here"
PW   = re.sub(r'[^A-Za-z0-9]', '', PW)   # strip spaces + invisible \xa0
print("cleaned pw length:", len(PW))      # MUST print 16
try:
    m = imaplib.IMAP4_SSL("imap.gmail.com", 993)
    m.login(USER, PW)
    m.select("INBOX", readonly=True)
    print("SUCCESS")
    m.logout()
except Exception as e:
    print("FAILED:", repr(e))
```

Read the output, then jump to the matching section below.

---

## FIX 1 — cleaned pw length is NOT 16

The app password isn't 16 clean characters. Causes:
- You pasted the regular Gmail password, not an App Password. Generate an App
  Password (Google Account → Security → 2-Step Verification → App passwords).
- Extra characters or it got truncated. Regenerate, copy fresh.

The `re.sub(r'[^A-Za-z0-9]', '', PW)` line must be in the app's `config.py` too,
applied to `GMAIL_APP_PASSWORD` every time it's read. This strips the invisible
non-breaking space (`\xa0`) that Google's screen copies in — the single most
common cause of "it looks right but fails".

---

## FIX 2 — `AUTHENTICATIONFAILED` / "Invalid credentials"

The connection works but login is rejected. In order of likelihood:
1. **App password belongs to a different account than `USER`.** The password only
   works for the account that generated it. Confirm both are the SAME account.
2. **Non-breaking space / space still in the password.** Confirm the sanitize
   line ran (length printed 16). If the app skips sanitization, add it.
3. **App password was revoked or never fully created.** Generate a brand-new one,
   wait 1–2 minutes (new ones can take a moment to activate), retry.
4. **2-Step Verification is OFF.** App passwords only exist with 2FA on. Turn on
   2FA, then generate the app password.

---

## FIX 3 — "Please log in via your web browser" / mentions IMAP disabled

IMAP access is off for the account.
- Gmail (web) → Settings (gear) → **See all settings** → **Forwarding and
  POP/IMAP** → **Enable IMAP** → Save.
- Then retry. (Personal Gmail sometimes ships with IMAP off.)

---

## FIX 4 — connection hangs / times out / SSL error

Wrong connection method.
- Must be `imaplib.IMAP4_SSL("imap.gmail.com", 993)` — SSL on port 993.
- NOT plain `IMAP4` on 143, NOT STARTTLS. If the app uses those, change it.
- If a corporate/venue network blocks 993, try a phone hotspot to confirm it's
  the network, not the code.

---

## FIX 5 — login SUCCEEDS in the test but FAILS in the app

Then Gmail/IMAP is fine — the app isn't getting the right value. Causes:
1. **The app isn't loading the credential.** It reads `GMAIL_APP_PASSWORD` from a
   place that's empty (env not loaded, wrong var name, `.env` not where the app
   runs). Print `repr()` of what the app actually receives right before
   `login()` — you'll usually see `''` or a placeholder.
2. **Sanitization runs in the test but not in the app.** Add the
   `re.sub(r'[^A-Za-z0-9]', '', val)` inside the app's credential read.
3. **Settings drawer value not applied.** If you typed the password into the app's
   Settings panel, confirm "Save for this session" actually pushed it into the
   runtime (into `os.environ` / the config path the fetch uses).

---

## STEP B — Paste-to-Antigravity fix prompt (drop-in)

If you want the agent to apply the robust version in one shot, paste this:

```
Fix gmail.py. Apply ALL of these exactly:
1. Before reading the password, sanitize it:
   pw = re.sub(r'[^A-Za-z0-9]', '', raw_pw)   # strips spaces and \xa0
   Log len(pw) — it must be 16.
2. Set imaplib._MAXLINE = 10000000 before connecting.
3. Connect with imaplib.IMAP4_SSL("imap.gmail.com", 993).
4. Wrap login in try/except Exception as e: show an inline
   "⚠️ Gmail Diagnostic: " + repr(e) in the UI AND log the full repr(e).
   Do not show a raw traceback.
5. Do NOT call mail.search(None, "ALL"). Instead:
   status, data = mail.select("INBOX", readonly=True)
   total = int(data[0])
   if total == 0: (try "[Gmail]/All Mail", else return [])
   start = max(1, total - 9); end = total
   fetch sequence numbers start..end with BODY.PEEK[], newest first.
6. Truncate each email body to ~1000 chars.
7. Log every stage: connecting, login result, select total, fetch count.
Then run it and show me the console log output.
```

The key line is #4 — once the app PRINTS the real error, the matching FIX above
ends this immediately.

---

## The one thing that usually fixes it

For a setup that's "2FA on, personal Gmail, IMAP enabled, app password with no
visible spaces" — which is the common case — the cause is almost always the
**invisible `\xa0` non-breaking space** copied from Google's app-password screen.
The `re.sub(r'[^A-Za-z0-9]', '', pw)` sanitize line is the fix. If that's already
in and it still fails, it's FIX 2.1 (password from a different account) or FIX 5
(app not loading the value).
