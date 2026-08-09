# TODO: Professional Landing Page + Registration

## Steps

- [x] Create TODO tracking file
- [x] 1. Create `styles_landing.css` (separate landing CSS, blue/white healthcare theme, responsive)
- [x] 2. Add `#landing-view` (hero, vision, mission, feature cards, CTA buttons) to `index.html`
- [x] 3. Add `#register-view` (registration form with role/specialization logic) to `index.html`
- [x] 4. Link `styles_landing.css` in `index.html`
- [x] 5. server.py: Add public `POST /api/auth/register` endpoint
- [x] 6. server.py: Update forgot-password message to "No account exists with this email address."
- [x] 7. auth.js: Open to Landing page first (not login)
- [x] 8. auth.js: Add landing/login/register view switching
- [x] 9. auth.js: Add registration submit handler + validation + role/specialization toggle
- [x] 10. Verify flow: Landing → Create Account → Login → Dashboard

## Verification Notes

- `server.py` compiles successfully (`py_compile` with `doraise=True` — no errors)
- `auth.js` passes `node --check` (no syntax errors)
- `styles_landing.css` uses `landing-*`/`register-*` prefixes matching index.html classes
- `index.html` register-view starts with `hidden` class so landing page shows first
- Register endpoint: `POST /api/auth/register` (public, no admin decorator)
- Strong password rules enforced: min 8 chars, 1 uppercase, 1 lowercase, 1 number, 1 special
- Forgot password message: "No account exists with this email address."
- Dashboard/consultation functionality unchanged
