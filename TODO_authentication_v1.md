# TODO — Authentication Integration (Version 1)

Scope: Authentication integration only. Do NOT change existing workflows.

## Steps
- [ ] 1. Protect backend routes with `@login_required` (consultations, patients, settings, transcribe, analyze).
- [ ] 2. Add `.auth-hidden` CSS rule to hide the app container until authenticated.
- [ ] 3. index.html: add `styles_auth.css` link.
- [ ] 4. index.html: add Login view markup (login/forgot tabs, show/hide password, remember me, alerts).
- [ ] 5. index.html: add Change Password modal markup.
- [ ] 6. index.html: replace placeholder header clinician with authenticated profile (avatar, name, role, specialization, online, dropdown).
- [ ] 7. index.html: add `auth.js` script tag.
- [ ] 8. Verify login flow, session persistence, profile rendering, change password, logout.
