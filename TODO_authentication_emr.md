# Phase 1 — Lightweight Authentication System

## Backend
- [ ] database.py: Add `users` table (user_id, full_name, email, password_hash, role, specialization, created_at)
- [ ] database.py: Add user helpers (get by email/id, create, count) + ensure_default_users()
- [ ] server.py: Add SECRET_KEY + Flask session config
- [ ] server.py: Add login_required decorator
- [ ] server.py: Add /api/auth/login, /api/auth/logout, /api/auth/me
- [ ] server.py: Protect data endpoints (consultations, patients, settings)

## Frontend
- [ ] styles_auth.css: Professional healthcare login page styles
- [ ] index.html: Add login view (hidden app-container by default)
- [ ] index.html: Replace placeholder header profile (name, role, specialization, logout)
- [ ] auth.js: Session check, login submit, toggle password, remember me, loading state, logout

## Verification
- [ ] Existing consultation workflow unchanged
- [ ] Login required before app access
- [ ] Header shows authenticated user
