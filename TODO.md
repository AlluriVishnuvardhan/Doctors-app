# Phase 1 — Frontend Authentication Layer (Wrap EMR)

## Backend (ALREADY COMPLETE — do not modify)
- [x] database.py: users table + audit_log + @default users + ownership columns
- [x] server.py: session config, auth APIs, decorators, user mgmt, audit API

## Frontend (Phase 1 scope)
- [ ] styles_auth.css: Professional healthcare login UI (blue/white, responsive, animations)
- [ ] index.html: Add Login view (hidden app-container by default)
- [ ] index.html: Add Forgot Password modal
- [ ] index.html: Add Change Password modal
- [ ] index.html: Replace placeholder header profile with authenticated user + dropdown
- [ ] index.html: Link styles_auth.css + auth.js
- [ ] auth.js: Session check (/api/auth/me), login submit, toggle password, remember me, loading, validation
- [ ] auth.js: Logout (destroy session, redirect, block Back button)
- [ ] auth.js: Change Password flow
- [ ] auth.js: Forgot Password flow (backend endpoint exists)

## NOT in Phase 1 (deferred to v2)
- User Management page / Admin CRUD
- Role-based sidebar restrictions
- Audit Logs UI
- Analytics by role / ownership / new statistics
- Reports changes

## Verification
- [ ] Existing consultation workflow unchanged
- [ ] Login required before app access
- [ ] Session persists on refresh
- [ ] Header shows authenticated user
- [ ] Logout destroys session + blocks Back button
