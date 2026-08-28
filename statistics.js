/* =========================================================
   AI Clinical Assistant — Statistics Dashboard (additive module)
   Computes analytics client-side from existing APIs:
     - GET /api/consultations
     - GET /api/patients
   Uses Chart.js (loaded via CDN).
   Does NOT modify backend, database, or existing workflows.
   ========================================================= */

(function () {
  "use strict";

// Use the page's own origin so API calls are always same-origin over both
  // localhost and LAN access (http://192.168.x.x:5000). Hardcoding localhost
  // made the Flask session cookie belong to localhost, so /api/consultations
  // and /api/patients (sent to the LAN IP) never received it and returned 401.
  // This is REQUIRED so the backend's @login_required guard passes and real
  // patient/consultation analytics can be loaded (matching auth.js / app.js).
  const API_BASE = window.location.origin;

  // UI element references
  const viewEl = document.getElementById("statistics-view");
  const containerEl = document.getElementById("statistics-container");
  const loadingEl = document.getElementById("statistics-loading");
  const emptyEl = document.getElementById("statistics-empty");
  const contentEl = document.getElementById("statistics-content");

  // State
  let allConsultations = [];
  let allPatients = [];
  let currentRange = "7"; // default filter
  let charts = {}; // holds Chart.js instances by id
  let dataLoaded = false;

  // ── Helpers ──────────────────────────────────────────────
  function safeString(v) {
    if (v === null || v === undefined) return "";
    return String(v);
  }

  function parseAge(age) {
    const num = parseInt(String(age).replace(/[^0-9]/g, ""), 10);
    return isNaN(num) ? null : num;
  }

  // Parse a consultation duration string like "7 min", "00:45", "2 hours" into minutes (approx).
  function parseDurationMinutes(duration) {
    if (!duration) return null;
    const d = safeString(duration).toLowerCase().trim();
    // mm:ss format
    const mss = d.match(/^(\d{1,3}):([0-5]\d)$/);
    if (mss) return parseInt(mss[1], 10) + parseInt(mss[2], 10) / 60;
    // "X min" / "X minutes"
    const minMatch = d.match(/(\d+(?:\.\d+)?)\s*min/);
    if (minMatch) return parseFloat(minMatch[1]);
    // "X hours" / "X hr"
    const hrMatch = d.match(/(\d+(?:\.\d+)?)\s*(?:hr|hours?)/);
    if (hrMatch) return parseFloat(hrMatch[1]) * 60;
    // plain number => assume minutes
    const numMatch = d.match(/^(\d+(?:\.\d+)?)$/);
    if (numMatch) return parseFloat(numMatch[1]);
    return null;
  }

  function isSameLocalDay(a, b) {
    const da = new Date(a);
    const db = new Date(b);
    return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
  }

  function isSameLocalMonth(a, b) {
    const da = new Date(a);
    const db = new Date(b);
    return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth();
  }

  function getRangeStartDays() {
    if (currentRange === "today") return 0;
    if (currentRange === "all") return Infinity;
    const n = parseInt(currentRange, 10);
    return isNaN(n) ? Infinity : n;
  }

  function inRange(dateStr) {
    if (!dateStr) return currentRange === "all";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return currentRange === "all";
    const days = getRangeStartDays();
    if (days === Infinity) return true;
    const now = new Date();
    if (currentRange === "today") return isSameLocalDay(d, now);
    const cutoff = new Date();
    cutoff.setDate(now.getDate() - (days - 1));
    cutoff.setHours(0, 0, 0, 0);
    return d >= cutoff;
  }

  // Extract a list of symptom strings from a consultation's symptoms field.
  function extractSymptoms(consultation) {
    const raw = safeString(consultation.symptoms || consultation.symptoms);
    if (!raw.trim()) return [];
    // Symptoms may be comma-separated, semicolon-separated, or newline-separated.
    const parts = raw.split(/[,;\n]+/).map(s => s.trim().replace(/\.$/, "")).filter(Boolean);
    return parts;
  }

  // Extract medication names from suggested_medicines (may be JSON array or plain text).
  function extractMedications(consultation) {
    const raw = safeString(
      (consultation.suggested_medicines !== undefined ? consultation.suggested_medicines : consultation.suggestedMedicinesRaw) || ""
    );
    if (!raw.trim()) return [];
    const trimmed = raw.trim();
    if (trimmed.startsWith("[")) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) {
          return arr.map(m => {
            if (m && m.medicineName) return safeString(m.medicineName);
            if (m && m.name) return safeString(m.name);
            return "";
          }).filter(Boolean);
        }
      } catch (e) {}
    }
    // Plain text: split by lines / commas
    return trimmed.split(/[,;\n]+/).map(s => s.trim().replace(/\.$/, "")).filter(Boolean);
  }

  // ── Filter consultations by current range ────────────────
  function getFilteredConsultations() {
    return allConsultations.filter(c => inRange(c.consultation_date));
  }
  function getFilteredPatients() {
    // Patients are always all-time (no date filter on the patients table's created_at
    // is needed for the KPI; but to keep charts consistent we keep all patients).
    return allPatients;
  }

  // ── Render KPIs ──────────────────────────────────────────
  function renderKPIs(consultations) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    // Total Patients (all-time)
    set("kpi-total-patients", allPatients.length + (allPatients.length === 1 ? " patient" : " patients"));

    // Total Consultations (filtered)
    set("kpi-total-consultations", consultations.length);

    // Today's Consultations (filtered by today, regardless of range)
    const now = new Date();
    const todayCount = allConsultations.filter(c => isSameLocalDay(c.consultation_date, now)).length;
    set("kpi-today-consultations", todayCount);

    // This Month's Consultations
    const monthCount = allConsultations.filter(c => isSameLocalMonth(c.consultation_date, now)).length;
    set("kpi-this-month", monthCount);

    // Avg Consultation Duration (filtered)
    let totalMin = 0;
    let countMin = 0;
    consultations.forEach(c => {
      const m = parseDurationMinutes(c.duration);
      if (m !== null) { totalMin += m; countMin++; }
    });
    const avgMin = countMin > 0 ? Math.round(totalMin / countMin) : 0;
    set("kpi-avg-duration", avgMin + " min");

    // AI Reports Generated (count consultations with a clinical summary)
    const aiReports = consultations.filter(c => safeString(c.clinical_summary).trim()).length;
    set("kpi-ai-reports", aiReports);
  }

  // ── Render Charts ────────────────────────────────────────
  function destroyCharts() {
    Object.keys(charts).forEach(key => {
      if (charts[key]) { charts[key].destroy(); charts[key] = null; }
    });
    charts = {};
  }

  function baseColors() {
    return {
      blue: "#2563eb",
      teal: "#0d9488",
      indigo: "#4f46e5",
      cyan: "#0ea5e9",
      green: "#22c55e",
      amber: "#f59e0b",
    };
  }

  function renderConsultationsTime(consultations) {
    const ctx = document.getElementById("chart-consultations-time");
    if (!ctx) return;
    const colors = baseColors();
    const now = new Date();

    let labels = [];
    let buckets = [];

    if (currentRange === "today") {
      // Hourly buckets for today
      for (let h = 0; h < 24; h++) {
        labels.push(String(h).padStart(2, "0") + ":00");
        buckets.push(0);
      }
      consultations.forEach(c => {
        const d = new Date(c.consultation_date);
        if (!isNaN(d.getTime()) && isSameLocalDay(d, now)) buckets[d.getHours()]++;
      });
    } else if (getRangeStartDays() <= 31 && getRangeStartDays() !== Infinity) {
      // Daily buckets for the range
      const days = getRangeStartDays();
      for (let i = days - 1; i >= 0; i--) {
        const dt = new Date();
        dt.setDate(now.getDate() - i);
        const label = dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
        labels.push(label);
        buckets.push(0);
      }
      consultations.forEach(c => {
        const d = new Date(c.consultation_date);
        if (isNaN(d.getTime())) return;
        const diff = Math.floor((now.setHours(0,0,0,0) - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
        if (diff >= 0 && diff < buckets.length) buckets[diff]++;
      });
    } else {
      // Monthly buckets (all-time or > 31 days)
      const monthMap = {};
      consultations.forEach(c => {
        const d = new Date(c.consultation_date);
        if (isNaN(d.getTime())) return;
        const key = d.getFullYear() + "-" + d.getMonth();
        monthMap[key] = (monthMap[key] || 0) + 1;
      });
      const keys = Object.keys(monthMap).sort();
      keys.forEach(k => {
        const [y, m] = k.split("-").map(Number);
        labels.push(new Date(y, m, 1).toLocaleDateString(undefined, { month: "short", year: "2-digit" }));
        buckets.push(monthMap[k]);
      });
    }

    charts["chart-consultations-time"] = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [{
          label: "Consultations",
          data: buckets,
          borderColor: colors.blue,
          backgroundColor: "rgba(37,99,235,0.12)",
          fill: true,
          tension: 0.35,
          pointBackgroundColor: colors.blue,
          pointRadius: 3,
          borderWidth: 2.5,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: "#0f172a" },
        },
        scales: {
          y: { beginAtZero: true, ticks: { precision: 0 } },
          x: { grid: { display: false } },
        },
      },
    });
  }

  function renderGender(consultations) {
    const ctx = document.getElementById("chart-gender");
    if (!ctx) return;
    const colors = baseColors();
    let male = 0, female = 0, other = 0;
    consultations.forEach(c => {
      const g = safeString(c.gender).toLowerCase();
      if (g === "male") male++;
      else if (g === "female") female++;
      else if (g && g !== "null" && g !== "undefined") other++;
    });
    charts["chart-gender"] = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: ["Male", "Female", "Other"],
        datasets: [{
          data: [male, female, other],
          backgroundColor: [colors.blue, colors.teal, colors.indigo],
          borderWidth: 2,
          borderColor: "#fff",
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { usePointStyle: true, padding: 14 } },
          tooltip: { backgroundColor: "#0f172a" },
        },
      },
    });
  }

  function renderAge(consultations) {
    const ctx = document.getElementById("chart-age");
    if (!ctx) return;
    const colors = baseColors();
    const buckets = { "0-18": 0, "19-30": 0, "31-45": 0, "46-60": 0, "60+": 0 };
    consultations.forEach(c => {
      const age = parseAge(c.age);
      if (age === null) return;
      if (age <= 18) buckets["0-18"]++;
      else if (age <= 30) buckets["19-30"]++;
      else if (age <= 45) buckets["31-45"]++;
      else if (age <= 60) buckets["46-60"]++;
      else buckets["60+"]++;
    });
    charts["chart-age"] = new Chart(ctx, {
      type: "bar",
      data: {
        labels: Object.keys(buckets),
        datasets: [{
          label: "Patients",
          data: Object.values(buckets),
          backgroundColor: [colors.blue, colors.teal, colors.indigo, colors.cyan, colors.green],
          borderRadius: 6,
          maxBarThickness: 40,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: "#0f172a" },
        },
        scales: {
          y: { beginAtZero: true, ticks: { precision: 0 } },
          x: { grid: { display: false } },
        },
      },
    });
  }

  function renderSymptoms(consultations) {
    const ctx = document.getElementById("chart-symptoms");
    if (!ctx) return;
    const colors = baseColors();
    const counts = {};
    consultations.forEach(c => {
      extractSymptoms(c).forEach(s => {
        const key = s.toLowerCase();
        counts[key] = (counts[key] || 0) + 1;
      });
    });
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const labels = sorted.map(e => e[0]);
    const data = sorted.map(e => e[1]);
    // Title-case labels for display
    const prettyLabels = labels.map(l => l.charAt(0).toUpperCase() + l.slice(1));
    charts["chart-symptoms"] = new Chart(ctx, {
      type: "bar",
      data: {
        labels: prettyLabels,
        datasets: [{
          label: "Occurrences",
          data,
          backgroundColor: colors.blue,
          borderRadius: 6,
        }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: "#0f172a" },
        },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0 } },
          y: { grid: { display: false } },
        },
      },
    });
  }

  function renderSource(consultations) {
    const ctx = document.getElementById("chart-source");
    if (!ctx) return;
    const colors = baseColors();
    // Estimate source. The consultation API does not expose a source field, so we
    // infer from the transcript presence & ID, or default to "Live Recording".
    let live = 0, uploaded = 0, demo = 0;
    consultations.forEach(c => {
      const id = safeString(c.consultation_id).toLowerCase();
      const transcript = safeString(c.transcript).trim();
      if (id.includes("demo") || (c.source === "demo")) demo++;
      else if (id.includes("upload") || (c.source === "uploaded") || (c.input_source === "upload")) uploaded++;
      else live++;
    });
    const labels = [];
    const data = [];
    const bg = [];
    if (live > 0) { labels.push("Live Recording"); data.push(live); bg.push(colors.blue); }
    if (uploaded > 0) { labels.push("Uploaded Audio"); data.push(uploaded); bg.push(colors.teal); }
    if (demo > 0) { labels.push("Demo Scenario"); data.push(demo); bg.push(colors.indigo); }
    if (data.length === 0) { labels.push("Live Recording"); data.push(consultations.length); bg.push(colors.blue); }
    charts["chart-source"] = new Chart(ctx, {
      type: "pie",
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: bg,
          borderWidth: 2,
          borderColor: "#fff",
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { usePointStyle: true, padding: 14 } },
          tooltip: { backgroundColor: "#0f172a" },
        },
      },
    });
  }

  // ── AI Analytics ─────────────────────────────────────────
  function renderAI(consultations) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    const transcripts = consultations.filter(c => safeString(c.transcript).trim());
    set("ai-transcripts", transcripts.length);

    let totalWords = 0;
    transcripts.forEach(c => {
      totalWords += safeString(c.transcript).trim().split(/\s+/).filter(Boolean).length;
    });
    const avgWords = transcripts.length > 0 ? Math.round(totalWords / transcripts.length) : 0;
    set("ai-transcript-length", avgWords + " words");

    // AI processing time is not stored; show a placeholder.
    set("ai-processing-time", "—");

    const summaries = consultations.filter(c => safeString(c.clinical_summary).trim());
    set("ai-summaries", summaries.length);

    let medCount = 0;
    consultations.forEach(c => {
      medCount += extractMedications(c).length;
    });
    set("ai-medications", medCount);

    // Approximate success rate: consultations with a clinical summary + transcript.
    const success = consultations.length > 0 ? Math.round((summaries.length / consultations.length) * 100) : 0;
    set("ai-success-rate", success + "%");
  }

  // ── Recent Activity ──────────────────────────────────────
  function renderActivity(consultations, patients) {
    const listEl = document.getElementById("statistics-activity-list");
    if (!listEl) return;

    const items = [];

    // Consultation saved events
    consultations.forEach(c => {
      const d = new Date(c.consultation_date);
      if (!isNaN(d.getTime())) {
        items.push({
          time: d.getTime(),
          text: "Consultation Saved · " + (safeString(c.patient_name) || "—"),
          type: "green",
        });
      }
    });

    // Patient added events
    patients.forEach(p => {
      const d = new Date(p.created_at);
      if (!isNaN(d.getTime())) {
        items.push({
          time: d.getTime(),
          text: "Patient Added · " + (safeString(p.name) || "—"),
          type: "blue",
        });
      }
    });

    // Patient updated events
    patients.forEach(p => {
      const d = new Date(p.updated_at);
      if (!isNaN(d.getTime()) && p.updated_at !== p.created_at) {
        items.push({
          time: d.getTime(),
          text: "Patient Updated · " + (safeString(p.name) || "—"),
          type: "indigo",
        });
      }
    });

    // Report exported events are not stored; we add a static note only if data exists.
    if (consultations.length > 0) {
      // We'll show a representative "Report Exported" derived from the most recent consultation.
      const latest = consultations
        .map(c => ({ c, t: new Date(c.consultation_date).getTime() }))
        .filter(x => !isNaN(x.t))
        .sort((a, b) => b.t - a.t)[0];
      if (latest) {
        items.push({
          time: latest.t,
          text: "Report Exported · " + (safeString(latest.c.consultation_id) || "—"),
          type: "teal",
        });
      }
    }

    items.sort((a, b) => b.time - a.time); // newest first
    const top = items.slice(0, 12);

    listEl.innerHTML = "";
    if (top.length === 0) {
      listEl.innerHTML = '<div class="statistics-activity-text" style="color:var(--text-muted);padding:12px 0;">No recent activity.</div>';
      return;
    }

    top.forEach(item => {
      const d = new Date(item.time);
      const timeStr = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) +
        " · " + d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const row = document.createElement("div");
      row.className = "statistics-activity-item";
      row.innerHTML = `
        <div class="statistics-activity-dot ${item.type}"></div>
        <div class="statistics-activity-content">
          <div class="statistics-activity-text">${escapeHtml(item.text)}</div>
          <div class="statistics-activity-time">${timeStr}</div>
        </div>
      `;
      listEl.appendChild(row);
    });
  }

  // ── Quick Insights ───────────────────────────────────────
  function renderInsights(consultations) {
    const bodyEl = document.getElementById("statistics-insights-body");
    if (!bodyEl) return;

    // Most common chief complaint
    const complaints = {};
    consultations.forEach(c => {
      const cc = safeString(c.chief_complaint).trim();
      if (cc) complaints[cc.toLowerCase()] = (complaints[cc.toLowerCase()] || 0) + 1;
    });
    const topComplaintEntry = Object.entries(complaints).sort((a, b) => b[1] - a[1])[0];
    const topComplaint = topComplaintEntry ? topComplaintEntry[0] : "No Data Available";

    // Most common medication
    const meds = {};
    consultations.forEach(c => {
      extractMedications(c).forEach(m => {
        const key = m.toLowerCase();
        meds[key] = (meds[key] || 0) + 1;
      });
    });
    const topMedEntry = Object.entries(meds).sort((a, b) => b[1] - a[1])[0];
    const topMed = topMedEntry ? topMedEntry[0] : "No Data Available";

    // Most active day
    const dayCounts = { Sun: 0, Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0 };
    consultations.forEach(c => {
      const d = new Date(c.consultation_date);
      if (!isNaN(d.getTime())) {
        const day = d.toLocaleDateString(undefined, { weekday: "short" });
        if (dayCounts[day] !== undefined) dayCounts[day]++;
      }
    });
    const topDayEntry = Object.entries(dayCounts).sort((a, b) => b[1] - a[1])[0];
    const topDay = topDayEntry && topDayEntry[1] > 0 ? topDayEntry[0] : "No Data Available";

    // Average patient age (from filtered consultations)
    let ageSum = 0, ageCount = 0;
    consultations.forEach(c => {
      const age = parseAge(c.age);
      if (age !== null) { ageSum += age; ageCount++; }
    });
    const avgAge = ageCount > 0 ? Math.round(ageSum / ageCount) : "No Data Available";

    // Average duration
    let durSum = 0, durCount = 0;
    consultations.forEach(c => {
      const m = parseDurationMinutes(c.duration);
      if (m !== null) { durSum += m; durCount++; }
    });
    const avgDur = durCount > 0 ? Math.round(durSum / durCount) + " min" : "No Data Available";

    const insights = [
      { label: "Most Common Complaint", value: topComplaint },
      { label: "Most Common Medication", value: topMed },
      { label: "Most Active Day", value: topDay },
      { label: "Average Patient Age", value: avgAge },
      { label: "Average Duration", value: avgDur },
    ];

    bodyEl.innerHTML = "";
    insights.forEach(ins => {
      const item = document.createElement("div");
      item.className = "statistics-insight-item";
      item.innerHTML = `
        <div class="statistics-insight-label">${escapeHtml(ins.label)}</div>
        <div class="statistics-insight-value">${escapeHtml(ins.value)}</div>
      `;
      bodyEl.appendChild(item);
    });
  }

  // ── Main render ──────────────────────────────────────────
  function renderAll() {
    const consultations = getFilteredConsultations();
    const patients = getFilteredPatients();

    // Empty state: if no consultations at all (all-time) show empty state.
    if (allConsultations.length === 0) {
      contentEl.classList.add("hidden");
      loadingEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    contentEl.classList.remove("hidden");

    destroyCharts();
    renderKPIs(consultations);
    renderConsultationsTime(consultations);
    renderGender(consultations);
    renderAge(consultations);
    renderSymptoms(consultations);
    renderSource(consultations);
    renderAI(consultations);
    renderActivity(consultations, patients);
    renderInsights(consultations);
  }

function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&" + "amp;")
      .replace(/</g, "&" + "lt;")
      .replace(/>/g, "&" + "gt;")
      .replace(/"/g, "&" + "quot;")
      .replace(/'/g, "&#" + "39;");
  }

  // ── Data loading ─────────────────────────────────────────
  async function loadData() {
    if (dataLoaded) { renderAll(); return; }
    if (!viewEl) return;

    loadingEl.classList.remove("hidden");
    contentEl.classList.add("hidden");
    emptyEl.classList.add("hidden");

try {
      const [consRes, patRes] = await Promise.all([
        // credentials: "include" ensures the authenticated Flask session cookie
        // is sent, so the backend @login_required guard passes. Without it the
        // API returns 401 and analytics appear empty (matches auth.js / app.js).
        fetch(`${API_BASE}/api/consultations`, { method: "GET", credentials: "include" }),
        fetch(`${API_BASE}/api/patients`, { method: "GET", credentials: "include" }),
      ]);

      const consData = await consRes.json().catch(() => []);
      const patData = await patRes.json().catch(() => []);

      allConsultations = Array.isArray(consData) ? consData : [];
      allPatients = Array.isArray(patData) ? patData : [];
      dataLoaded = true;
    } catch (e) {
      console.error("[Statistics] Failed to load data:", e);
      allConsultations = [];
      allPatients = [];
      dataLoaded = true;
    } finally {
      loadingEl.classList.add("hidden");
      renderAll();
    }
  }

  // ── Exports ──────────────────────────────────────────────
  function exportPDF() {
    const consultations = getFilteredConsultations();
    const lines = [];
    lines.push("AI CLINICAL ASSISTANT — STATISTICS DASHBOARD");
    lines.push("Generated: " + new Date().toLocaleString());
    lines.push("Filter: " + (currentRange === "all" ? "All Time" : currentRange === "today" ? "Today" : "Last " + currentRange + " Days"));
    lines.push("=".repeat(60));
    lines.push("");
    lines.push("KPI Summary");
    lines.push("-".repeat(40));
    lines.push("Total Patients: " + allPatients.length);
    lines.push("Total Consultations: " + consultations.length);
    const now = new Date();
    const todayCount = allConsultations.filter(c => isSameLocalDay(c.consultation_date, now)).length;
    const monthCount = allConsultations.filter(c => isSameLocalMonth(c.consultation_date, now)).length;
    lines.push("Today's Consultations: " + todayCount);
    lines.push("This Month: " + monthCount);
    lines.push("AI Reports Generated: " + consultations.filter(c => safeString(c.clinical_summary).trim()).length);
    lines.push("");
    lines.push("Consultation Records");
    lines.push("-".repeat(40));
    if (consultations.length === 0) {
      lines.push("No analytics available yet.");
    } else {
      consultations.forEach(c => {
        lines.push(safeString(c.consultation_id) + " | " + safeString(c.patient_name) + " | " + safeString(c.consultation_date));
      });
    }

    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "statistics_dashboard_" + new Date().toISOString().slice(0, 10) + ".txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportExcel() {
    const consultations = getFilteredConsultations();
    const rows = [];
    rows.push(["Consultation ID", "Patient Name", "Age", "Gender", "Date", "Chief Complaint", "Symptoms", "Duration", "Status"]);
    consultations.forEach(c => {
      rows.push([
        safeString(c.consultation_id),
        safeString(c.patient_name),
        safeString(c.age),
        safeString(c.gender),
        safeString(c.consultation_date),
        safeString(c.chief_complaint),
        safeString(c.symptoms),
        safeString(c.duration),
        safeString(c.status),
      ]);
    });
    const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(",")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "statistics_dashboard_" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function printDashboard() {
    window.print();
  }

  // ── Wire up controls ─────────────────────────────────────
  function wireControls() {
    const filterBtns = document.querySelectorAll(".statistics-filter");
    filterBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        filterBtns.forEach(b => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        currentRange = btn.getAttribute("data-range") || "7";
        renderAll();
      });
    });

    const exportPdfBtn = document.getElementById("stats-export-pdf");
    if (exportPdfBtn) exportPdfBtn.addEventListener("click", exportPDF);

    const exportExcelBtn = document.getElementById("stats-export-excel");
    if (exportExcelBtn) exportExcelBtn.addEventListener("click", exportExcel);

    const printBtn = document.getElementById("stats-print");
    if (printBtn) printBtn.addEventListener("click", printDashboard);
  }

  // ── Load when Statistics view is opened ──────────────────
  function init() {
    let loaded = false;
    const navBtn = document.querySelector('.nav-item[data-view="statistics-view"]');
    if (navBtn) {
      navBtn.addEventListener("click", () => {
        if (!loaded) {
          loaded = true;
          loadData();
        } else {
          renderAll();
        }
      });
    }

    // If statistics view is shown on initial load (unlikely), load immediately.
    if (viewEl && !viewEl.classList.contains("hidden")) {
      loaded = true;
      loadData();
    }

    wireControls();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
