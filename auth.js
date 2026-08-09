/* =========================================================
   AI Clinical Assistant — Authentication Layer (Phase 1)
   Handles: session check, login, logout, forgot/change password,
   header profile rendering. Wraps the existing EMR without
   modifying any existing JS IDs or workflows.
   ========================================================= */

(function () {
  "use strict";

  // Use the page's own origin so API calls are always same-origin over both
  // localhost and LAN access (http://192.168.x.x:5000). Hardcoding localhost
  // made the Flask session cookie belong to localhost, so /api/transcribe
  // (sent to the LAN IP) never received it and returned 401.
  const API_BASE = window.location.origin;

// ── Element references ──────────────────────────────────
  const loginView = document.getElementById("login-view");
  const landingView = document.getElementById("landing-view");
  const registerView = document.getElementById("register-view");
  const appContainer = document.querySelector(".app-container");

  // Landing page buttons
  const landingSigninBtn = document.getElementById("landing-signin-btn");
  const landingCreateBtn = document.getElementById("landing-create-btn");

  // Registration form
  const registerForm = document.getElementById("register-form");
  const regFullName = document.getElementById("reg-full-name");
  const regEmail = document.getElementById("reg-email");
  const regPhone = document.getElementById("reg-phone");
  const regPassword = document.getElementById("reg-password");
  const regConfirmPassword = document.getElementById("reg-confirm-password");
  const regRole = document.getElementById("reg-role");
  const regSpecializationField = document.getElementById("reg-specialization-field");
  const regSpecialization = document.getElementById("reg-specialization");
  const regAlert = document.getElementById("register-alert");
  const regBtn = document.getElementById("register-create-btn");
  const regBtnLabel = document.querySelector(".register-btn-label");
  const regTogglePassword = document.getElementById("reg-toggle-password");
  const regEyeOff = document.getElementById("reg-eye-off");
  const regEyeOn = document.getElementById("reg-eye-on");
  const regToggleConfirm = document.getElementById("reg-toggle-confirm");
  const regConfirmEyeOff = document.getElementById("reg-confirm-eye-off");
  const regConfirmEyeOn = document.getElementById("reg-confirm-eye-on");
  const registerBackBtn = document.getElementById("register-back-btn");

  // Login form
  const loginForm = document.getElementById("auth-login-form");
  const loginEmail = document.getElementById("auth-email");
  const loginPassword = document.getElementById("auth-password");
  const loginRemember = document.getElementById("auth-remember");
  const loginError = document.getElementById("auth-login-alert");
  const loginBtn = document.getElementById("auth-login-btn");
  const loginBtnLabel = document.getElementById("auth-login-btn-label");
  const loginToggle = document.getElementById("auth-toggle-password");
  const loginEyeOff = document.getElementById("auth-eye-off");
  const loginEyeOn = document.getElementById("auth-eye-on");

  // Forgot password (tab + modal)
  const forgotTab = document.getElementById("auth-tab-forgot");
  const loginTab = document.getElementById("auth-tab-login");
  const loginTabPane = document.getElementById("auth-login-pane");
  const forgotTabPane = document.getElementById("auth-forgot-pane");
  const forgotForm = document.getElementById("auth-forgot-form");
  const forgotEmail = document.getElementById("auth-forgot-email");
  const forgotNew = document.getElementById("auth-forgot-new");
  const forgotConfirm = document.getElementById("auth-forgot-confirm");
  const forgotAlert = document.getElementById("auth-forgot-alert");
  const forgotBtn = document.getElementById("auth-forgot-btn");
  const forgotBtnLabel = document.getElementById("auth-forgot-btn-label");
  const forgotBack = document.getElementById("auth-forgot-back");

  // Change password modal
  const changeModal = document.getElementById("change-password-modal");
  const changeForm = document.getElementById("change-password-form");
  const changeCurrent = document.getElementById("auth-change-current");
  const changeNew = document.getElementById("auth-change-new");
  const changeConfirm = document.getElementById("auth-change-confirm");
  const changeAlert = document.getElementById("auth-change-alert");
  const changeBtn = document.getElementById("auth-change-btn");
  const changeBtnLabel = document.getElementById("auth-change-btn-label");
  const changeCancel = document.getElementById("auth-change-cancel");

  // Profile dropdown
  const profileTrigger = document.getElementById("auth-profile-trigger");
  const profileDropdown = document.getElementById("auth-profile-dropdown");
  const profileAvatar = document.getElementById("auth-profile-avatar");
  const profileName = document.getElementById("auth-profile-name");
  const profileRole = document.getElementById("auth-profile-role");
  const profileSpecialization = document.getElementById("auth-profile-specialization");
  const dropdownName = document.getElementById("auth-dd-name");
  const dropdownMeta = document.getElementById("auth-dd-meta");
  const ddChangePassword = document.getElementById("auth-dd-change-password");
  const ddLogout = document.getElementById("auth-dd-logout");

  // ── State ───────────────────────────────────────────────
  let currentUser = null;

  // ── Helpers ─────────────────────────────────────────────
  function show(el, show) {
    if (el) el.classList.toggle("hidden", !show);
  }

function setBtnLoading(btn, btnLabel, loading, loadingText) {
    if (!btn) return;
    if (loading) {
      btn.classList.add("loading");
      btn.disabled = true;
      if (btnLabel) btnLabel.textContent = loadingText || "Please wait...";
    } else {
      btn.classList.remove("loading");
      btn.disabled = false;
      if (btnLabel && btnLabel.dataset && btnLabel.dataset.label) {
        btnLabel.textContent = btnLabel.dataset.label;
      }
    }
  }

  function showAlert(el, message, type) {
    if (!el) return;
    el.textContent = message || "";
    el.className = "auth-alert show " + (type || "error");
  }

  function hideAlert(el) {
    if (el) el.className = "auth-alert";
  }

  function initials(name) {
    const s = String(name || "").trim();
    if (!s) return "U";
    const parts = s.split(/\s+/).filter(Boolean);
    const letters = parts.slice(0, 2).map(p => p[0]).join("");
    return letters.toUpperCase() || "U";
  }

function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      if (c === "&") return "&" + "amp;";
      if (c === "<") return "&" + "lt;";
      if (c === ">") return "&" + "gt;";
      if (c === '"') return "&" + "quot;";
      return "&#" + "39;";
    });
  }

// ── Session / view control ──────────────────────────────
function showApp(user) {
    currentUser = user;
    if (landingView) landingView.classList.add("hidden");
    if (registerView) registerView.classList.add("hidden");
    if (loginView) loginView.classList.add("hidden");
    if (appContainer) appContainer.classList.remove("auth-hidden");
    renderHeader(user);
    // Reset back-button trap now that the user is authenticated.
    window.onpopstate = null;
    // Notify app.js that auth is ready (harmless no-op if absent).
    if (typeof window.__onAuthReady === "function") {
      try { window.__onAuthReady(user); } catch (e) {}
    }
  }

  // Switching helpers for the embedded landing auth card. These only
  // toggle tabs/panes inside the single #landing-view and do NOT hide it.
  // api/login/register/forgot endpoints + session handling are unchanged.
  function setLandingAuthPane(tabName) {
    if (landingView) landingView.classList.remove("hidden");
    if (typeof window.__landingSwitchAuthTab === "function") {
      try { window.__landingSwitchAuthTab(tabName); } catch (e) {}
    }
  }

  function showLanding() {
    // Public landing page (single scrollable view). Hide app + auth card.
    if (landingView) landingView.classList.remove("hidden");
    if (loginView) loginView.classList.add("hidden");
    if (registerView) registerView.classList.add("hidden");
    if (appContainer) appContainer.classList.add("auth-hidden");
    // Prevent Back button from returning to protected content.
    try {
      window.history.pushState({ auth: true }, "");
      window.onpopstate = function () {
        window.history.pushState({ auth: true }, "");
      };
    } catch (e) {}
  }

  function showLogin() {
    // Show the landing page with the embedded Sign In pane active.
    showLanding();
    setLandingAuthPane("signin");
    // Ensure the app stays hidden.
    if (appContainer) appContainer.classList.add("auth-hidden");
  }

  function showRegister() {
    // Show the landing page with the embedded Create Account pane active.
    showLanding();
    setLandingAuthPane("register");
    if (registerForm) registerForm.reset();
    if (regSpecializationField) regSpecializationField.classList.add("hidden");
    if (regAlert) regAlert.className = "register-alert";
    // Ensure the app stays hidden.
    if (appContainer) appContainer.classList.add("auth-hidden");
  }

  // ── Header rendering ────────────────────────────────────
  function renderHeader(user) {
    if (!user) return;
    const name = user.full_name || "";
    const role = user.role || "";
    const spec = user.specialization || "";

    // Avatar initials
    if (profileAvatar) profileAvatar.textContent = initials(name);

    // Header info
    if (profileName) profileName.textContent = name;
    if (profileRole) profileRole.textContent = role + (spec ? " · " + spec : "");

    // Specialization line (if present) — use a dedicated element
    if (profileSpecialization) {
      profileSpecialization.textContent = spec;
      show(profileSpecialization, !!spec);
    }

    // Dropdown header
    if (dropdownName) dropdownName.textContent = name;
    if (dropdownMeta) dropdownMeta.textContent = role + (spec ? " · " + spec : "");

    // Mirror into the existing app header (doctor name / role) so reports &
    // consultations use the authenticated doctor. These are the same elements
    // that app.js's updateDashboardHeaderFromSettings() targets.
    const clinicianNameEl = document.querySelector(".clinician-info .clinician-name");
    const clinicianRoleEl = document.querySelector(".clinician-info .clinician-role");
    if (clinicianNameEl && name) {
      clinicianNameEl.textContent = name;
      // If the old clinician block is hidden, this is a no-op.
    }
    if (clinicianRoleEl && role) {
      clinicianRoleEl.textContent = role + (spec ? " · " + spec : "");
    }

    // Persist a lightweight session snapshot for cross-module read (app.js can
    // read window.__authUser). The authoritative session remains server-side.
    window.__authUser = {
      user_id: user.user_id,
      full_name: name,
      role: role,
      specialization: spec,
      email: user.email,
    };
  }

  // ── Session restore ─────────────────────────────────────
  async function restoreSession() {
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        method: "GET",
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.user) {
          showApp(data.user);
          return;
        }
      }
} catch (e) {
      // Backend unreachable — fall through to the landing page.
    }
    showLanding();
  }

  // ── Landing page buttons ───────────────────────────────
  if (landingSigninBtn) landingSigninBtn.addEventListener("click", () => showLogin());
  if (landingCreateBtn) landingCreateBtn.addEventListener("click", () => showRegister());
  if (registerBackBtn) registerBackBtn.addEventListener("click", () => showLogin());

  // ── Registration: role → specialization toggle ─────────
  if (regRole) {
    regRole.addEventListener("change", () => {
      const role = (regRole.value || "").trim();
      if (regSpecializationField) {
        regSpecializationField.classList.toggle("hidden", role !== "Doctor");
      }
    });
  }

  // ── Registration: show / hide password toggles ─────────
  if (regTogglePassword && regPassword) {
    regTogglePassword.addEventListener("click", () => {
      const isHidden = regPassword.type === "password";
      regPassword.type = isHidden ? "text" : "password";
      if (regEyeOff) show(regEyeOff, !isHidden);
      if (regEyeOn) show(regEyeOn, isHidden);
    });
  }
  if (regToggleConfirm && regConfirmPassword) {
    regToggleConfirm.addEventListener("click", () => {
      const isHidden = regConfirmPassword.type === "password";
      regConfirmPassword.type = isHidden ? "text" : "password";
      if (regConfirmEyeOff) show(regConfirmEyeOff, !isHidden);
      if (regConfirmEyeOn) show(regConfirmEyeOn, isHidden);
    });
  }

  // ── Registration submit ────────────────────────────────
  if (registerForm) {
    registerForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (regAlert) regAlert.className = "register-alert";

      const fullName = (regFullName.value || "").trim();
      const email = (regEmail.value || "").trim();
      const phone = (regPhone.value || "").trim();
      const password = regPassword.value || "";
      const confirmPassword = regConfirmPassword.value || "";
      const role = (regRole.value || "").trim();
      const specialization = (regSpecialization.value || "").trim();

      // Client-side validation
      if (!fullName) { showRegAlert("Full name is required."); mark(regFullName); return; }
      if (!email) { showRegAlert("Email is required."); mark(regEmail); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showRegAlert("Please enter a valid email address."); mark(regEmail); return; }
      if (!password) { showRegAlert("Password is required."); mark(regPassword); return; }
      if (password.length < 8) { showRegAlert("Password must be at least 8 characters."); mark(regPassword); return; }
      if (!/[A-Z]/.test(password)) { showRegAlert("Password must include at least one uppercase letter."); mark(regPassword); return; }
      if (!/[a-z]/.test(password)) { showRegAlert("Password must include at least one lowercase letter."); mark(regPassword); return; }
      if (!/\d/.test(password)) { showRegAlert("Password must include at least one number."); mark(regPassword); return; }
      if (!/[^A-Za-z0-9]/.test(password)) { showRegAlert("Password must include at least one special character."); mark(regPassword); return; }
      if (password !== confirmPassword) { showRegAlert("Passwords do not match."); mark(regConfirmPassword); return; }
      if (!role) { showRegAlert("Please select a role."); mark(regRole); return; }
      if (role === "Doctor" && !specialization) { showRegAlert("Specialization is required for doctors."); mark(regSpecialization); return; }

      setBtnLoading(regBtn, regBtnLabel, true, "Creating account...");
      try {
        const res = await fetch(`${API_BASE}/api/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            full_name: fullName,
            email: email,
            phone: phone,
            password: password,
            confirm_password: confirmPassword,
            role: role,
            specialization: specialization,
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
          showRegAlert((data && data.error) || "Account creation failed.", "error");
          return;
        }

        showRegAlert("Account created successfully.", "success");
        if (registerForm) registerForm.reset();
        // Redirect to login after a short delay.
        setTimeout(() => showLogin(), 1500);
      } catch (err) {
        console.error("[Auth] Registration failed:", err);
        showRegAlert("Could not reach the server. Is the backend running?");
      } finally {
        setBtnLoading(regBtn, regBtnLabel, false, "Create Account");
      }
    });
  }

  function showRegAlert(message, type) {
    if (!regAlert) return;
    regAlert.textContent = message || "";
    regAlert.className = "register-alert show " + (type || "error");
  }

  function mark(el) {
    if (el) {
      el.classList.add("error");
      setTimeout(() => el.classList.remove("error"), 2500);
    }
  }

  // ── Login submit ────────────────────────────────────────
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      hideAlert(loginError);

      const email = (loginEmail.value || "").trim();
      const password = loginPassword.value || "";

      // Validation
      if (!email) {
        showAlert(loginError, "Please enter your email address.");
        if (loginEmail) loginEmail.classList.add("error");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAlert(loginError, "Please enter a valid email address.");
        if (loginEmail) loginEmail.classList.add("error");
        return;
      }
      if (!password) {
        showAlert(loginError, "Please enter your password.");
        if (loginPassword) loginPassword.classList.add("error");
        return;
      }

      setBtnLoading(loginBtn, loginBtnLabel, true, "Signing in...");
      try {
        const res = await fetch(`${API_BASE}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            email: email,
            password: password,
            remember: !!(loginRemember && loginRemember.checked),
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
          const msg = (data && data.error) || "Invalid email or password.";
          showAlert(loginError, msg);
          return;
        }

        showApp(data.user);
      } catch (err) {
        console.error("[Auth] Login failed:", err);
        showAlert(loginError, "Could not reach the server. Is the backend running?");
      } finally {
        setBtnLoading(loginBtn, loginBtnLabel, false, "Sign in");
      }
    });
  }

  // Clear error state on input
  [loginEmail, loginPassword].forEach(el => {
    if (el) {
      el.addEventListener("input", () => {
        el.classList.remove("error");
        hideAlert(loginError);
      });
    }
  });

  // ── Show / Hide password (login) ────────────────────────
  if (loginToggle && loginPassword) {
    loginToggle.addEventListener("click", () => {
      const isHidden = loginPassword.type === "password";
      loginPassword.type = isHidden ? "text" : "password";
      if (loginEyeOff) show(loginEyeOff, !isHidden);
      if (loginEyeOn) show(loginEyeOn, isHidden);
    });
  }

  // ── Tabs: Login / Forgot ────────────────────────────────
  function switchAuthTab(tab) {
    const isLogin = tab === "login";
    if (loginTab) loginTab.classList.toggle("active", isLogin);
    if (forgotTab) forgotTab.classList.toggle("active", !isLogin);
    if (loginTabPane) loginTabPane.classList.toggle("hidden", !isLogin);
    if (forgotTabPane) forgotTabPane.classList.toggle("hidden", isLogin);
    hideAlert(loginError);
    hideAlert(forgotAlert);
  }

if (loginTab) loginTab.addEventListener("click", () => switchAuthTab("login"));
  if (forgotTab) forgotTab.addEventListener("click", () => switchAuthTab("forgot"));
  if (forgotBack) forgotBack.addEventListener("click", () => switchAuthTab("login"));

  // "Forgot password?" quick link inside the Sign In pane → open the Forgot tab.
  const quickForgot = document.getElementById("auth-quick-forgot");
  if (quickForgot) quickForgot.addEventListener("click", () => switchAuthTab("forgot"));

  // ── Forgot password ─────────────────────────────────────
  if (forgotForm) {
    forgotForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      hideAlert(forgotAlert);

      const email = (forgotEmail.value || "").trim();
      const newPassword = forgotNew.value || "";
      const confirmPassword = forgotConfirm.value || "";

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAlert(forgotAlert, "Please enter a valid email address.");
        return;
      }
      if (!newPassword) {
        showAlert(forgotAlert, "Please enter a new password.");
        return;
      }
      if (newPassword.length < 6) {
        showAlert(forgotAlert, "Password must be at least 6 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        showAlert(forgotAlert, "Passwords do not match.");
        return;
      }

      setBtnLoading(forgotBtn, forgotBtnLabel, true, "Resetting...");
      try {
        const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            email: email,
            new_password: newPassword,
            confirm_password: confirmPassword,
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
          showAlert(forgotAlert, (data && data.error) || "Password reset failed.");
          return;
        }

        showAlert(forgotAlert, "Password reset successfully. Please log in.", "success");
        forgotForm.reset();
        setTimeout(() => switchAuthTab("login"), 1200);
      } catch (err) {
        console.error("[Auth] Forgot password failed:", err);
        showAlert(forgotAlert, "Could not reach the server. Is the backend running?");
      } finally {
        setBtnLoading(forgotBtn, forgotBtnLabel, false, "Reset Password");
      }
    });
  }

  // ── Change password modal ───────────────────────────────
  function openChangePassword() {
    if (!changeModal) return;
    changeModal.classList.remove("hidden");
    if (changeForm) changeForm.reset();
    hideAlert(changeAlert);
    if (changeCurrent) changeCurrent.focus();
    closeDropdown();
  }

  function closeChangePassword() {
    if (changeModal) changeModal.classList.add("hidden");
  }

  if (changeForm) {
    changeForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      hideAlert(changeAlert);

      const currentPassword = changeCurrent.value || "";
      const newPassword = changeNew.value || "";
      const confirmPassword = changeConfirm.value || "";

      if (!currentPassword) {
        showAlert(changeAlert, "Please enter your current password.");
        return;
      }
      if (!newPassword) {
        showAlert(changeAlert, "Please enter a new password.");
        return;
      }
      if (newPassword.length < 6) {
        showAlert(changeAlert, "Password must be at least 6 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        showAlert(changeAlert, "Passwords do not match.");
        return;
      }

      setBtnLoading(changeBtn, changeBtnLabel, true, "Saving...");
      try {
        const res = await fetch(`${API_BASE}/api/auth/change-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
            confirm_password: confirmPassword,
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
          showAlert(changeAlert, (data && data.error) || "Password change failed.");
          return;
        }

        showAlert(changeAlert, "Password changed successfully.", "success");
        if (changeForm) changeForm.reset();
        setTimeout(closeChangePassword, 1200);
      } catch (err) {
        console.error("[Auth] Change password failed:", err);
        showAlert(changeAlert, "Could not reach the server. Is the backend running?");
      } finally {
        setBtnLoading(changeBtn, changeBtnLabel, false, "Change Password");
      }
    });
  }

  if (changeCancel) changeCancel.addEventListener("click", closeChangePassword);

  // Close change modal on overlay click
  const changeOverlay = document.querySelector("#change-password-modal .auth-modal-overlay");
  if (changeOverlay) changeOverlay.addEventListener("click", closeChangePassword);

  // ── Profile dropdown ────────────────────────────────────
  function openDropdown() {
    if (profileDropdown) profileDropdown.classList.add("open");
  }

  function closeDropdown() {
    if (profileDropdown) profileDropdown.classList.remove("open");
  }

  if (profileTrigger) {
    profileTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = profileDropdown && profileDropdown.classList.contains("open");
      if (isOpen) closeDropdown();
      else openDropdown();
    });
  }

  // Close dropdown on outside click
  document.addEventListener("click", (e) => {
    if (profileTrigger && profileTrigger.contains(e.target)) return;
    if (profileDropdown && profileDropdown.contains(e.target)) return;
    closeDropdown();
  });

  if (ddChangePassword) ddChangePassword.addEventListener("click", openChangePassword);

  // ── Logout ──────────────────────────────────────────────
  async function doLogout() {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } catch (e) {
      // Ignore network errors on logout; clear local state regardless.
    }
currentUser = null;
    window.__authUser = null;
    try { sessionStorage.clear(); } catch (e2) {}
    showLanding();
  }

  if (ddLogout) ddLogout.addEventListener("click", doLogout);

  // ── Kick off ────────────────────────────────────────────
  // Hide the app container until authenticated.
  if (appContainer) appContainer.classList.add("auth-hidden");

  // Listen for a custom event so the main app can trigger logout if needed.
  window.__authLogout = doLogout;

  restoreSession();
})();
