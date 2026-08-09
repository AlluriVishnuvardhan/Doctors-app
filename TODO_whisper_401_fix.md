# Whisper 401 Session/Cookie Fix — TODO

## ROOT CAUSE
`auth.js` hardcoded `API_BASE = "http://localhost:5000"` while the app was
accessed over LAN (`http://192.168.x.x:5000`). The Flask session cookie was set
for `localhost:5000`, so `/api/transcribe` (sent to `192.168.x.x:5000`) never
received the cookie → Flask `@login_required` returned 401 → "Session expired."

## Steps
- [x] 1. `auth.js`: change `API_BASE = "http://localhost:5000"` → `window.location.origin`
- [x] 2. `server.py`: add explicit safe session cookie config
- [x] 3. `server.py`: add safe `[AUTH DEBUG]` logs (login, /api/auth/me)
- [x] 4. `server.py`: add safe `[TRANSCRIBE DEBUG]` log in @login_required transcribe
- [x] 5. `app.js`: add safe `[TRANSCRIBE DEBUG]` log around transcribe response
- [ ] 6. Restart Flask, test via same URL, verify transcript succeeds

## Verification Notes
- `auth.js` step 1: confirmed `const API_BASE = window.location.origin;`
- `server.py` step 2: confirmed explicit `SESSION_COOKIE_*` config block (name, HttpOnly,
  SameSite=Lax, Secure=False for LAN HTTP, Path=/, Domain=None host-only).
- `server.py` step 3: confirmed `[AUTH DEBUG]` logs in `login_required`, `auth_login`,
  and `auth_me`.
- `server.py` step 4: confirmed `[TRANSCRIBE DEBUG]` log at top of `/api/transcribe`.
- `app.js` step 5: confirmed `[TRANSCRIBE DEBUG]` console logs around both the
  microphone-blob transcribe response and the file-upload transcribe response.

## Remaining
- Step 6 is a manual runtime test: restart Flask (e.g. `python server.py`), open the
  app via the SAME URL used to log in, record/upload audio, and confirm the
  transcript is returned (and that `[TRANSCRIBE DEBUG] /api/transcribe response status=200`
  appears in the browser console).

