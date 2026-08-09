# -*- coding: utf-8 -*-
"""Rebuild the landing section of index.html for the premium SaaS redesign.

Strategy:
  - Replace the old fixed #landing-view + #register-view + #login-view blocks
    with a single scrollable #landing-view premium page that embeds the
    right-hand auth card (Sign In / Create Account / Forgot Password).
  - All authentication form/field IDs that auth.js binds to are PRESERVED
    exactly, so auth.js validation + submission keep working unchanged.
  - #login-view and #register-view are removed; auth.js null-guards all those
    lookups, so showLogin()/showRegister() become harmless no-ops.
  - landing.js handles tab switching/animations. Added before auth.js.
"""
import io

INDEX = "index.html"

NEW_LANDING = '''
  <!-- ══════════════════════════════════════════════════════════════
       PREMIUM LANDING PAGE (shown first, before authentication)
       The right-hand auth card embeds the existing Sign In / Create
       Account / Forgot Password forms. auth.js keeps owning all
       authentication logic; IDs are unchanged.
       ══════════════════════════════════════════════════════════════ -->
  <div id="landing-view" class="landing-view">

    <!-- ── Premium healthcare background ─────────────────────────── -->
    <div class="lp-bg" aria-hidden="true">
      <div class="lp-glow g1"></div>
      <div class="lp-glow g2"></div>
      <div class="lp-glow g3"></div>
      <div class="lp-bg-skyline"></div>
      <div class="lp-bg-eeg">
        <svg viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 60 L180 60 L220 30 L260 90 L300 50 L320 60 L480 60 L520 20 L560 100 L600 55 L640 60 L760 60 L800 40 L840 82 L880 58 L960 60 L1200 60" />
        </svg>
      </div>
      <span class="lp-cross c1"></span>
      <span class="lp-cross c2"></span>
      <span class="lp-cross c3"></span>
      <span class="lp-cross c4"></span>
      <span class="lp-cross c5"></span>
      <span class="lp-cross c6"></span>
      <div id="particle-field"></div>
    </div>

    <!-- ── Sticky header ─────────────────────────────────────────── -->
    <header class="lp-header" id="landing-header">
      <a class="lp-brand" href="#landing-top">
        <span class="lp-brand-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4.8 2.3A.3.3 0 1 0 4.5 2h-.1a7.9 7.9 0 0 0-4.3 7 7.9 7.9 0 0 0 6 7.7v1.6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1.6a7.9 7.9 0 0 0 6-7.7 7.9 7.9 0 0 0-4.3-7h-.1a.3.3 0 0 0-.3.3v.4" />
            <path d="M12 2v6" />
            <path d="m9 5 3 3 3-3" />
            <circle cx="12" cy="18" r="2" />
          </svg>
        </span>
        <span class="lp-brand-text">
          <h2>AI Clinical Assistant</h2>
          <p>Intelligent Medical Scribe &amp; Clinical Insights</p>
        </span>
      </a>

      <ul class="lp-nav-list" id="landing-nav-list">
        <li><a href="#landing-top">Home</a></li>
        <li><a href="#landing-features">Features</a></li>
        <li><a href="#landing-about">About</a></li>
        <li><a href="#landing-contact">Contact</a></li>
      </ul>

      <div class="lp-header-actions">
        <button type="button" class="lp-btn lp-btn-ghost lp-btn-sm lp-ripple-host" id="landing-signin-btn">Sign In</button>
        <button type="button" class="lp-btn lp-btn-primary lp-btn-sm lp-ripple-host" id="landing-create-btn">Create Account</button>
        <button type="button" class="lp-menu-btn" id="landing-menu-btn" aria-label="Toggle menu" aria-expanded="false">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
      </div>
    </header>

    <main class="lp-main" id="landing-top">
      <!-- ── HERO (65 / 35 split) ──────────────────────────────── -->
      <section class="lp-hero" id="landing-hero">
        <div class="lp-hero-copy">
          <span class="lp-badge">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 5.6L20 10l-5.6 2.4L12 18l-2.4-5.6L4 10l5.6-2.4z"/></svg>
            AI-Powered Clinical Assistant
          </span>
          <h1>AI-Powered <span class="grad">Clinical Assistant</span><br />for Modern Healthcare</h1>
          <p class="lp-hero-sub">Transform doctor–patient conversations into structured clinical insights using AI-powered medical transcription, patient management, and fully automated clinical documentation.</p>

          <div class="lp-hero-cta">
            <button type="button" class="lp-btn lp-btn-primary lp-btn-lg lp-ripple-host lp-btn" id="landing-hero-create">
              <span>Create Account</span>
            </button>
            <button type="button" class="lp-btn lp-btn-outline lp-btn-lg lp-ripple-host" id="landing-hero-signin">Sign In</button>
          </div>

          <div class="lp-hero-trust">
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> HIPAA Aware</span>
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> End-to-End Encryption</span>
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Trusted by 500+ Doctors</span>
          </div>
        </div>

        <div class="lp-hero-visual" id="hero-visual">
          <div class="lp-hero-img-wrap">
            <img class="lp-hero-img" src="static/images/doctor-hero.svg" alt="Doctor using a laptop with the AI Clinical Assistant dashboard" onerror="this.style.display='none'" />

            <span class="lp-float-card fc-blue">
              <span class="fc-ico bg-primary-light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/></svg></span>
              Live Voice Transcription
            </span>
            <span class="lp-float-card fc-teal">
              <span class="fc-ico bg-teal-light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></span>
              AI Clinical Summary
            </span>
            <span class="lp-float-card fc-indigo">
              <span class="fc-ico bg-indigo-light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
              Patient Insights
            </span>
            <span class="lp-float-card fc-green">
              <span class="fc-ico bg-green-light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
              Secure Medical Records
            </span>
            <span class="lp-float-card fc-sky">
              <span class="fc-ico bg-sky-light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16h6"/></svg></span>
              Medicine Recommendation
            </span>
            <span class="lp-float-card fc-rose">
              <span class="fc-ico bg-rose-light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
              HIPAA Secure
            </span>

            <span class="lp-beat b1">&hearts;</span>
            <span class="lp-beat b2">&hearts;</span>
          </div>
        </div>

        <!-- ── RIGHT: floating auth card (35%) ─────────────────── -->
        <div class="lp-auth-wrap" id="landing-contact">
          <div class="lp-auth-card">
            <div class="lp-auth-tabs" role="tablist">
              <button type="button" class="lp-auth-tab active" data-landing-auth-tab="signin" role="tab" aria-selected="true">Sign In</button>
              <button type="button" class="lp-auth-tab" data-landing-auth-tab="register" role="tab" aria-selected="false">Create Account</button>
            </div>

            <div class="lp-auth-logo">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4.8 2.3A.3.3 0 1 0 4.5 2h-.1a7.9 7.9 0 0 0-4.3 7 7.9 7.9 0 0 0 6 7.7v1.6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1.6a7.9 7.9 0 0 0 6-7.7 7.9 7.9 0 0 0-4.3-7h-.1a.3.3 0 0 0-.3.3v.4" />
                <path d="M12 2v6" />
                <path d="m9 5 3 3 3-3" />
                <circle cx="12" cy="18" r="2" />
              </svg>
            </div>

            <!-- ── SIGN IN pane ────────────────────────────── -->
            <div class="lp-auth-pane active" data-landing-auth-pane="signin">
              <div class="lp-auth-head">
                <h3>Welcome Back</h3>
                <p>Sign in to your clinical workspace</p>
              </div>
              <form class="lp-form" id="auth-login-form" novalidate>
                <div class="lp-alert" id="auth-login-alert" role="alert"></div>

                <div class="lp-field">
                  <label for="auth-email">Email Address</label>
                  <input type="email" id="auth-email" class="lp-input" placeholder="doctor@hospital.com" autocomplete="email" />
                </div>

                <div class="lp-field">
                  <label for="auth-password">Password</label>
                  <div class="lp-input-wrap">
                    <input type="password" id="auth-password" class="lp-input" placeholder="Enter your password" autocomplete="current-password" />
                    <button type="button" class="lp-pw-toggle" id="landing-toggle-password" aria-label="Show or hide password">
                      <svg id="landing-eye-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>
                      <svg id="landing-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
                    </button>
                  </div>
                </div>

                <div class="lp-row-between">
                  <label class="lp-checkbox">
                    <input type="checkbox" id="auth-remember" />
                    <span>Remember me</span>
                  </label>
                  <button type="button" class="lp-link-btn" id="auth-quick-forgot">Forgot password?</button>
                </div>

                <button type="submit" class="lp-btn lp-btn-primary lp-btn-md lp-ripple-host" id="auth-login-btn">
                  <span class="lp-spinner"></span>
                  <span class="lp-btn-label" id="auth-login-btn-label" data-label="Sign in">Sign In</span>
                </button>

                <div class="lp-auth-divider">or continue with</div>
                <button type="button" class="lp-google-btn lp-ripple-host" aria-label="Continue with Google (UI only)">
                  <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.1a7.06 7.06 0 0 1 0-4.2V7.06H2.18a11.3 11.3 0 0 0 0 9.88l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06L5.84 9.9C6.71 7.31 9.14 5.38 12 5.38z"/></svg>
                  <span>Continue with Google</span>
                </button>
              </form>
              <div class="lp-auth-foot">
                Don&rsquo;t have an account?
                <button type="button" class="lp-link-btn" data-landing-auth-tab="register">Create Account</button>
              </div>
            </div>

            <!-- ── FORGOT PASSWORD pane (inside Sign In) ─────── -->
            <div class="lp-auth-pane" data-landing-auth-pane="forgot">
              <div class="lp-auth-head">
                <h3>Forgot Password</h3>
                <p>Reset your account password</p>
              </div>
              <form class="lp-form" id="auth-forgot-form" novalidate>
                <div class="lp-alert" id="auth-forgot-alert" role="alert"></div>

                <div class="lp-field">
                  <label for="auth-forgot-email">Email Address</label>
                  <input type="email" id="auth-forgot-email" class="lp-input" placeholder="doctor@hospital.com" autocomplete="email" />
                </div>
                <div class="lp-field">
                  <label for="auth-forgot-new">New Password</label>
                  <input type="password" id="auth-forgot-new" class="lp-input" placeholder="At least 6 characters" autocomplete="new-password" />
                </div>
                <div class="lp-field">
                  <label for="auth-forgot-confirm">Confirm New Password</label>
                  <input type="password" id="auth-forgot-confirm" class="lp-input" placeholder="Re-enter new password" autocomplete="new-password" />
                </div>

                <button type="submit" class="lp-btn lp-btn-primary lp-btn-md lp-ripple-host" id="auth-forgot-btn">
                  <span class="lp-spinner"></span>
                  <span class="lp-btn-label" id="auth-forgot-btn-label" data-label="Reset Password">Reset Password</span>
                </button>

                <div class="lp-auth-back-row">
                  <button type="button" class="lp-link-btn" id="auth-forgot-back">← Back to Sign In</button>
                </div>
              </form>
            </div>

            <!-- ── CREATE ACCOUNT pane ───────────────────────── -->
            <div class="lp-auth-pane" data-landing-auth-pane="register">
              <div class="lp-auth-head">
                <h3>Create Account</h3>
                <p>Join the AI Clinical Assistant platform</p>
              </div>
              <form class="lp-form" id="register-form" novalidate>
                <div class="lp-alert" id="register-alert" role="alert"></div>

                <div class="lp-field">
                  <label for="reg-full-name">Full Name</label>
                  <input type="text" id="reg-full-name" class="lp-input" placeholder="e.g., Dr. Jennifer Vance" autocomplete="name" />
                </div>

                <div class="lp-grid-2">
                  <div class="lp-field">
                    <label for="reg-email">Email</label>
                    <input type="email" id="reg-email" class="lp-input" placeholder="doctor@hospital.com" autocomplete="email" />
                  </div>
                  <div class="lp-field">
                    <label for="reg-phone">Phone Number</label>
                    <input type="tel" id="reg-phone" class="lp-input" placeholder="9876543210" autocomplete="tel" />
                  </div>
                </div>

                <div class="lp-grid-2">
                  <div class="lp-field">
                    <label for="reg-password">Password</label>
                    <div class="lp-input-wrap">
                      <input type="password" id="reg-password" class="lp-input" placeholder="Enter password" autocomplete="new-password" />
                      <button type="button" class="lp-pw-toggle" id="landing-toggle-reg-password" aria-label="Show or hide password">
                        <svg id="landing-reg-eye-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>
                        <svg id="landing-reg-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
                      </button>
                    </div>
                  </div>
                  <div class="lp-field">
                    <label for="reg-confirm-password">Confirm Password</label>
                    <div class="lp-input-wrap">
                      <input type="password" id="reg-confirm-password" class="lp-input" placeholder="Re-enter password" autocomplete="new-password" />
                      <button type="button" class="lp-pw-toggle" id="landing-toggle-reg-confirm" aria-label="Show or hide confirm password">
                        <svg id="landing-reg-confirm-eye-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>
                        <svg id="landing-reg-confirm-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
                      </button>
                    </div>
                  </div>
                </div>
                <div class="lp-input-hint">Min 8 chars · 1 uppercase · 1 lowercase · 1 number · 1 special character</div>

                <div class="lp-grid-2">
                  <div class="lp-field">
                    <label for="reg-role">Role</label>
                    <select id="reg-role" class="lp-input">
                      <option value="" disabled selected>Select role</option>
                      <option value="Doctor">Doctor</option>
                      <option value="Receptionist">Receptionist</option>
                      <option value="Administrator">Administrator</option>
                    </select>
                  </div>
                  <div class="lp-field" id="reg-specialization-field">
                    <label for="reg-specialization">Specialization</label>
                    <select id="reg-specialization" class="lp-input">
                      <option value="" disabled selected>Select specialization</option>
                      <option>General Medicine</option>
                      <option>Cardiology</option>
                      <option>Neurology</option>
                      <option>Orthopedics</option>
                      <option>Pediatrics</option>
                      <option>Dermatology</option>
                      <option>ENT</option>
                      <option>Gynecology</option>
                      <option>Psychiatry</option>
                      <option>Emergency Medicine</option>
                      <option>Other</option>
                    </select>
                  </div>
                </div>

                <button type="submit" class="lp-btn lp-btn-primary lp-btn-md lp-ripple-host" id="register-create-btn">
                  <span class="lp-spinner"></span>
                  <span class="lp-btn-label" data-label="Create Account">Create Account</span>
                </button>
              </form>
              <div class="lp-auth-foot">
                Already have an account?
                <button type="button" class="lp-link-btn" id="register-back-btn">Sign In</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ── FEATURES ─────────────────────────────────────────── -->
      <section class="lp-section" id="landing-features">
        <div class="lp-section-head" data-reveal>
          <span class="lp-eyebrow">Key Features</span>
          <h2>Everything You Need for Clinical Documentation</h2>
          <p>Powered by local-first AI that turns every consultation into accurate, structured, and secure medical records.</p>
        </div>

        <div class="lp-features-grid">
          <div class="lp-feature-card" data-reveal>
            <div class="lp-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><line x1="12" y1="19" x2="12" y2="22"/></svg></div>
            <h3>AI Medical Transcription</h3>
            <p>Accurate, local speech-to-text that captures doctor–patient encounters in real time with high precision.</p>
          </div>
          <div class="lp-feature-card" data-reveal>
            <div class="lp-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/></svg></div>
            <h3>Patient Management</h3>
            <p>Centralized patient records with searchable profiles, demographics, and complete consult history.</p>
          </div>
          <div class="lp-feature-card" data-reveal>
            <div class="lp-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
            <h3>Clinical Insights</h3>
            <p>AI extracts symptoms, medical history, and impressions to surface actionable clinical understanding.</p>
          </div>
          <div class="lp-feature-card" data-reveal>
            <div class="lp-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg></div>
            <h3>Smart Reports</h3>
            <p>Generate professional, exportable clinical reports with a couple of clicks for every consultation.</p>
          </div>
          <div class="lp-feature-card" data-reveal>
            <div class="lp-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7h18"/><path d="M6 12h12"/><path d="M9 17h6"/><path d="M3 7v14"/></svg></div>
            <h3>Consultation History</h3>
            <p>A complete, searchable timeline of past encounters with full detail and one-click review.</p>
          </div>
          <div class="lp-feature-card" data-reveal>
            <div class="lp-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div>
            <h3>Secure Medical Records</h3>
            <p>End-to-end encrypted, role-based access keeps sensitive patient data safe and compliant.</p>
          </div>
        </div>
      </section>

      <!-- ── VISION & MISSION ───────────────────────────────── -->
      <section class="lp-section" id="landing-about">
        <div class="lp-section-head" data-reveal>
          <span class="lp-eyebrow">Why We Exist</span>
          <h2>Vision &amp; Mission</h2>
        </div>
        <div class="lp-vm-grid">
          <div class="lp-vm-card vision" data-reveal>
            <div class="lp-vm-top">
              <span class="lp-vm-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg></span>
              <svg class="lp-vm-art" viewBox="0 0 74 74" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="#2563eb" opacity=".15"/><circle cx="34" cy="8" r="5" fill="#0ea5e9" opacity=".18"/><circle cx="26" cy="28" r="9" fill="#0d9488" opacity=".16"/><circle cx="8" cy="34" r="6" fill="#6366f1" opacity=".14"/><path d="M0 62h74" stroke="#2563eb" stroke-opacity=".25"/></svg>
            </div>
            <h3>Vision</h3>
            <p>Empower healthcare professionals using AI-assisted documentation to improve patient care and clinical outcomes.</p>
          </div>
          <div class="lp-vm-card mission" data-reveal>
            <div class="lp-vm-top">
              <span class="lp-vm-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg></span>
              <svg class="lp-vm-art" viewBox="0 0 74 74" fill="none" aria-hidden="true"><polyline points="0,58 20,58 30,34 40,66 50,46 74,46" stroke="#0d9488" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".5"/><circle cx="52" cy="16" r="6" fill="#0d9488" opacity=".18"/><circle cx="18" cy="18" r="5" fill="#2563eb" opacity=".15"/></svg>
            </div>
            <h3>Mission</h3>
            <p>Reduce administrative workload and allow doctors to spend more time with patients through seamless AI documentation.</p>
          </div>
        </div>
      </section>

      <!-- ── STATISTICS ─────────────────────────────────────── -->
      <section class="lp-section" id="landing-stats">
        <div class="lp-stats" data-reveal>
          <div class="lp-stat">
            <div class="lp-stat-value"><span data-counter data-target="10000">0</span>+</div>
            <div class="lp-stat-label">Consultations</div>
          </div>
          <div class="lp-stat">
            <div class="lp-stat-value"><span data-counter data-target="500">0</span>+</div>
            <div class="lp-stat-label">Doctors</div>
          </div>
          <div class="lp-stat">
            <div class="lp-stat-value"><span data-counter data-target="98" data-suffix="%">0%</span></div>
            <div class="lp-stat-label">AI Accuracy</div>
          </div>
          <div class="lp-stat">
            <div class="lp-stat-value"><span data-counter data-target="99.9" data-decimals="1" data-suffix="%">0%</span></div>
            <div class="lp-stat-label">System Uptime</div>
          </div>
        </div>
      </section>

      <!-- ── TRUST ──────────────────────────────────────────── -->
      <section class="lp-section" id="landing-trust">
        <div class="lp-trust" data-reveal>
          <div class="lp-trust-head">
            <h3>Trusted by Healthcare Professionals</h3>
            <p>Built for clinics, hospitals, and private practices.</p>
          </div>
          <div class="lp-trust-badges">
            <span class="lp-trust-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> HIPAA Ready</span>
            <span class="lp-trust-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 7 9 18l-5-5"/></svg> Cloud Secure</span>
            <span class="lp-trust-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2l2.4 5.6L20 10l-5.6 2.4L12 18l-2.4-5.6L4 10l5.6-2.4z"/></svg> AI Powered</span>
            <span class="lp-trust-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> End-to-End Encrypted</span>
            <span class="lp-trust-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-5 8-5s8 1 8 5"/></svg> Role Based Access</span>
            <span class="lp-trust-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> Secure Records</span>
          </div>
        </div>
      </section>
    </main>

    <!-- ── FOOTER ───────────────────────────────────────────── -->
    <footer class="lp-footer">
      <div class="lp-footer-inner">
        <div class="lp-footer-brand">
          <a class="lp-brand" href="#landing-top">
            <span class="lp-brand-logo">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4.8 2.3A.3.3 0 1 0 4.5 2h-.1a7.9 7.9 0 0 0-4.3 7 7.9 7.9 0 0 0 6 7.7v1.6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1.6a7.9 7.9 0 0 0 6-7.7 7.9 7.9 0 0 0-4.3-7h-.1a.3.3 0 0 0-.3.3v.4" />
                <path d="M12 2v6" />
                <path d="m9 5 3 3 3-3" />
                <circle cx="12" cy="18" r="2" />
              </svg>
            </span>
            <span class="lp-brand-text">
              <h2>AI Clinical Assistant</h2>
            </span>
          </a>
          <p>Transforming doctor–patient conversations into structured, secure, AI-powered clinical documentation.</p>
        </div>

        <div class="lp-footer-col">
          <h4>Quick Links</h4>
          <ul>
            <li><a href="#landing-features">Features</a></li>
            <li><a href="#landing-about">Vision &amp; Mission</a></li>
            <li><a href="#landing-stats">Statistics</a></li>
            <li><a href="#landing-trust">Security</a></li>
          </ul>
        </div>

        <div class="lp-footer-col">
          <h4>Legal</h4>
          <ul>
            <li><a href="#">Privacy Policy</a></li>
            <li><a href="#">Terms of Service</a></li>
            <li><a href="#">Support</a></li>
            <li><a href="#landing-contact">Contact</a></li>
          </ul>
        </div>

        <div class="lp-footer-col">
          <h4>Get in Touch</h4>
          <span class="lp-footer-email">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 6 10-6"/></svg>
            support@aiclinicalassistant.com
          </span>
        </div>
      </div>
      <div class="lp-footer-bottom">
        <span>© <span id="lp-year">2024</span> AI Clinical Assistant. All rights reserved.</span>
        <span>Secure · HIPAA-grade · Local-first medical documentation</span>
      </div>
    </footer>
  </div>

'''

EXTRA_CSS = '''

/* Landing embedded auth grid + extra utilities (appended to styles_landing.css) */
.lp-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.lp-auth-back-row { display: flex; justify-content: center; padding-top: 4px; }
#landing-contact { scroll-margin-top: 90px; }
#landing-top, #landing-features, #landing-about, #landing-stats, #landing-trust { scroll-margin-top: 84px; }
@media (max-width: 640px) {
  .lp-grid-2 { grid-template-columns: 1fr; }
}
'''

CSS_EXTRA_PATH = "styles_landing.css"

def read(path):
    with io.open(path, "r", encoding="utf-8") as f:
        return f.read()

def write(path, content):
    with io.open(path, "w", encoding="utf-8") as f:
        f.write(content)

def main():
    text = read(INDEX)

    start_marker = '<div id="landing-view" class="landing-view">'
    end_marker = '  <!-- Change Password Modal -->'

    if start_marker not in text:
        raise SystemExit("ERROR: landing start marker not found")
    if end_marker not in text:
        raise SystemExit("ERROR: end marker (Change Password Modal) not found")

    i1 = text.index(start_marker)
    i2 = text.index(end_marker)

    before = text[:i1]
    tail = text[i2:]

    # Add landing.js before auth.js (keeping auth.js last among auth scripts).
    if '<script src="landing.js"></script>' not in tail:
        tail = tail.replace('<script src="auth.js"></script>',
                            '<script src="landing.js"></script>\n  <script src="auth.js"></script>', 1)

    rebuilt = before + NEW_LANDING + tail

    # Normalize the (now-removed) old duplicate blocks fully gone.
    for probe in ['id="register-view"', 'id="login-view"', 'id="auth-forgot-pane"', 'id="auth-login-pane"']:
        if probe in rebuilt:
            raise SystemExit("ERROR: lingering old auth block: " + probe)

    write(INDEX, rebuilt)
    print("OK: index.html rebuilt. landing.js wired before auth.js.")

    # Append the extra CSS for the embedded 2-col grids + scroll-margins.
    css = read(CSS_EXTRA_PATH)
    if '.lp-grid-2' not in css:
        write(CSS_EXTRA_PATH, css + EXTRA_CSS)
        print("OK: styles_landing.css appended extra helpers.")
    else:
        print("OK: styles_landing.css already has helpers.")

if __name__ == "__main__":
    main()

