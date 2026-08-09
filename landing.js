/* =========================================================
   AI Clinical Assistant — Premium Landing Page
   UI-only interactions and animations.

   IMPORTANT:
   - Authentication remains 100% owned by auth.js.
   - This file only handles animations, the in-page
     Sign In / Create Account / Forgot Password tab
     switching, header scroll state, smooth scrolling,
     counters, parallax, and scroll-reveal.
   - The landing forms reuse the EXISTING auth form IDs
     (auth-login-form / register-form / auth-forgot-form)
     so auth.js validation + API calls keep working
     exactly as before.
   ========================================================= */

(function () {
  "use strict";

  var API_BASE = "http://localhost:5000";

  /* ── Helpers ─────────────────────────────────────────── */
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  /* ── Landing auth tab switching (Sign In / Create Account / Forgot) ──
     These are the VISIBLE tabs inside the landing auth card.
     They toggle which form pane is displayed. The forms themselves
     are the same forms auth.js already binds to.                    */
  var authTabs = $all("[data-landing-auth-tab]");
  var authPanes = $all("[data-landing-auth-pane]");

  function switchAuthTab(tabName) {
    authTabs.forEach(function (tab) {
      var active = tab.getAttribute("data-landing-auth-tab") === tabName;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    authPanes.forEach(function (pane) {
      pane.classList.toggle("active", pane.getAttribute("data-landing-auth-pane") === tabName);
    });
  }

  authTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      switchAuthTab(tab.getAttribute("data-landing-auth-tab"));
    });
  });

/* ── Forgot password quick link (inside Sign In pane) ──
     The forgot link uses the SAME id auth.js binds (#auth-quick-forgot).
     We additionally switch the landing card to the forgot pane.       */
  var quickForgot = $("#auth-quick-forgot");
  if (quickForgot) {
    quickForgot.addEventListener("click", function (e) {
      e.preventDefault();
      switchAuthTab("forgot");
    });
  }

  var forgotBack = $("#auth-forgot-back");
  if (forgotBack) {
    forgotBack.addEventListener("click", function (e) {
      e.preventDefault();
      switchAuthTab("signin");
    });
  }

  /* ── Hero CTA buttons scroll to & open the auth card ── */
  var authWrap = $("#landing-contact");
  function scrollToAuth() {
    if (!authWrap) return;
    var headerOffset = (landingHeader && landingHeader.offsetHeight) || 72;
    var top = authWrap.getBoundingClientRect().top + window.pageYOffset - headerOffset;
    window.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
  }
  var heroCreate = $("#landing-hero-create");
  if (heroCreate) heroCreate.addEventListener("click", function () { switchAuthTab("register"); scrollToAuth(); });
  var heroSignin = $("#landing-hero-signin");
  if (heroSignin) heroSignin.addEventListener("click", function () { switchAuthTab("signin"); scrollToAuth(); });

  /* ── Header Sign In / Create Account also scroll to card ──
     auth.js binds these ids to showLogin()/showRegister() which now
     switch the landing auth tabs. We add a scroll so the card is seen. */
  var headerSignin = $("#landing-signin-btn");
  if (headerSignin) headerSignin.addEventListener("click", scrollToAuth);
  var headerCreate = $("#landing-create-btn");
  if (headerCreate) headerCreate.addEventListener("click", scrollToAuth);

  /* ── Header: transparent → glass sticky on scroll ────── */
  var landingHeader = $("#landing-header");
  var hero = $("#landing-hero");

  function onScroll() {
    var y = window.scrollY || window.pageYOffset || 0;
    if (landingHeader) {
      landingHeader.classList.toggle("is-scrolled", y > 24);
    }
if (hero) {
      // Subtle parallax on the hero visual.
      var speed = 0.18;
      var visual = $("#hero-visual");
      if (visual && visual.classList.contains("revealed")) {
        var ty = clamp(y * speed, 0, 120);
        visual.style.transform = "translate3d(0," + ty + "px,0)";
      }
    }
  }

  if (landingHeader) window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ── Smooth scrolling for anchor navigation ──────────── */
  $all('a[href^="#"]').forEach(function (anchor) {
    anchor.addEventListener("click", function (e) {
      var id = anchor.getAttribute("href");
      if (!id || id === "#") return;
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      var headerOffset = (landingHeader && landingHeader.offsetHeight) || 72;
      var top = target.getBoundingClientRect().top + window.pageYOffset - headerOffset;
      window.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
    });
  });

  /* ── Button ripple effect ────────────────────────────── */
  function attachRipple(btn) {
    if (!btn || btn.dataset.ripple) return;
    btn.dataset.ripple = "1";
    btn.addEventListener("click", function (e) {
      var rect = btn.getBoundingClientRect();
      var d = Math.max(rect.width, rect.height) * 2;
      var ripple = document.createElement("span");
      ripple.className = "lp-ripple";
      ripple.style.width = ripple.style.height = d + "px";
      ripple.style.left = (e.clientX - rect.left - d / 2) + "px";
      ripple.style.top = (e.clientY - rect.top - d / 2) + "px";
      btn.appendChild(ripple);
      window.setTimeout(function () { ripple.remove(); }, 650);
    });
  }

  $all(".lp-ripple-host").forEach(attachRipple);

  /* ── Animated counters (IntersectionObserver) ────────── */
  function animateCounter(el) {
    var target = parseFloat(el.getAttribute("data-target"));
    if (isNaN(target)) return;
    var decimals = parseInt(el.getAttribute("data-decimals") || "0", 10);
    var suffix = el.getAttribute("data-suffix") || "";
    var duration = 1800;
    var start = null;

    function frame(now) {
      if (!start) start = now;
      var p = Math.min((now - start) / duration, 1);
      // easeOutCubic
      var eased = 1 - Math.pow(1 - p, 3);
      var val = target * eased;
      el.textContent = val.toFixed(decimals) + suffix;
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  var counters = $all("[data-counter]");
  if ("IntersectionObserver" in window && counters.length) {
    var counterObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var el = entry.target;
          animateCounter(el);
          counterObserver.unobserve(el);
        }
      });
    }, { threshold: 0.4 });
    counters.forEach(function (c) { counterObserver.observe(c); });
  } else {
    counters.forEach(function (el) {
      el.textContent = el.getAttribute("data-target") + (el.getAttribute("data-suffix") || "");
    });
  }

/* ── Scroll-reveal animation (IntersectionObserver) ──── */
  // Observe both the generic [data-reveal] and the premium [data-lp-reveal]
  // variants (fade-down/up/left/right/zoom). Both add the .revealed class.
  var revealEls = $all("[data-reveal], [data-lp-reveal]");
  if ("IntersectionObserver" in window && revealEls.length) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("revealed");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el) { revealObserver.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("revealed"); });
  }

  /* ── Floating particles (generated, subtle) ──────────── */
  var particleField = $("#particle-field");
  if (particleField && !particleField.children.length) {
    var count = window.innerWidth < 768 ? 14 : 24;
    for (var i = 0; i < count; i++) {
      var dot = document.createElement("span");
      dot.className = "lp-particle";
      var size = 3 + Math.random() * 6;
      dot.style.width = dot.style.height = size + "px";
      dot.style.left = Math.random() * 100 + "%";
      dot.style.animationDuration = (12 + Math.random() * 18) + "s";
      dot.style.animationDelay = (Math.random() * 10) + "s";
      particleField.appendChild(dot);
    }
  }

  /* ── Mobile header menu toggle ───────────────────────── */
  var menuBtn = $("#landing-menu-btn");
  var navList = $("#landing-nav-list");
  if (menuBtn && navList) {
    menuBtn.addEventListener("click", function () {
      var open = navList.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    // Close menu when a nav link is clicked.
    $all("#landing-nav-list a").forEach(function (a) {
      a.addEventListener("click", function () {
        navList.classList.remove("open");
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ── Password visibility toggles (landing card copies) ──
     These are separate from auth.js's toggles (different IDs) but
     do the same thing. They keep the UI consistent in the landing
     card while auth.js continues to own form submission.       */
  function wirePasswordToggle(btnId, inputId, eyeOnId, eyeOffId) {
    var btn = document.getElementById(btnId);
    var input = document.getElementById(inputId);
    if (!btn || !input) return;
    btn.addEventListener("click", function () {
      var hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      var eyeOn = document.getElementById(eyeOnId);
      var eyeOff = document.getElementById(eyeOffId);
      if (eyeOn) eyeOn.style.display = hidden ? "block" : "none";
      if (eyeOff) eyeOff.style.display = hidden ? "none" : "block";
    });
  }

  wirePasswordToggle("landing-toggle-password", "auth-password", "landing-eye-on", "landing-eye-off");
  wirePasswordToggle("landing-toggle-reg-password", "reg-password", "landing-reg-eye-on", "landing-reg-eye-off");
  wirePasswordToggle("landing-toggle-reg-confirm", "reg-confirm-password", "landing-reg-confirm-eye-on", "landing-reg-confirm-eye-off");

  /* ── Role → specialization toggle (same behavior as auth.js) ── */
  var regRoleLanding = document.getElementById("reg-role");
  var regSpecField = document.getElementById("reg-specialization-field");
  if (regRoleLanding && regSpecField) {
    regRoleLanding.addEventListener("change", function () {
      regSpecField.classList.toggle("hidden", regRoleLanding.value !== "Doctor");
    });
  }

  /* ── Keep the old #login-view tabs in sync (auth.js uses them) ──
     auth.js's #auth-quick-forgot opens the forgot pane inside the
     hidden #login-view. If the user ever lands there (post-register
     redirect), make sure our landing card also reflects it.        */
  var legacyQuickForgot = $("#auth-quick-forgot");
  if (legacyQuickForgot) {
    legacyQuickForgot.addEventListener("click", function () {
      switchAuthTab("forgot");
    });
  }

  /* Expose the switch function for auth.js (optional, additive). */
  window.__landingSwitchAuthTab = switchAuthTab;
})();

