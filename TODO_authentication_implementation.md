# TODO — Authentication Implementation

Goal: Wire the existing auth layer so the app is gated behind Login.

## Steps
- [ ] 1. Add `.auth-hidden` CSS rule to styles_auth.css
- [ ] 2. index.html: add `styles_auth.css` link in <head>
- [ ] 3. index.html: add Login view markup (#login-view) with login/forgot tabs, email, password, remember me, alerts
- [ ] 4. index.html: add Change Password modal markup
- [ ] 5. index.html: replace placeholder header clinician with authenticated profile + dropdown
- [ ] 6. index.html: add `auth.js` script tag
- [ ] 7. Verify the app opens to Login when no session; login/refresh/logout work; pages protected
