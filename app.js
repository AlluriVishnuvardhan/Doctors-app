      // AI Clinical Assistant — Real Whisper Transcription
// All transcripts come exclusively from recorded microphone audio via local Whisper.
// No mock, hardcoded, or fallback dialogue is ever generated.

document.addEventListener("DOMContentLoaded", () => {
  // Use the page's own origin so API calls are always same-origin. This is
  // REQUIRED for the Flask session cookie to be sent reliably over both
  // localhost and LAN access (http://192.168.x.x:5000); hardcoding
  // localhost made /api/transcribe a cross-site request whose session cookie
  // is dropped by the browser's SameSite=Lax default, causing a 401.
  const API_BASE = window.location.origin;

  /**
   * Safe fetch wrapper that handles JSON response parsing robustly.
   * - Enforces credentials: "include" by default so Flask session cookies are sent.
   * - Inspects response.text() and Content-Type before calling JSON.parse().
   * - Checks response.ok and extracts structured backend error message.
   * - Never throws "Unexpected end of JSON input".
   */
  async function safeFetchJson(url, options = {}) {
    const fetchOptions = {
      credentials: "include",
      ...options,
      headers: {
        "Accept": "application/json",
        ...(options.headers || {}),
      },
    };

    let response;
    try {
      response = await fetch(url, fetchOptions);
    } catch (netErr) {
      console.error(`[Network Error] safeFetchJson failed for ${url}:`, netErr);
      return {
        ok: false,
        status: 0,
        contentType: "",
        data: null,
        error: `Could not connect to backend server (${netErr.message}). Make sure server.py is running on port 5000.`,
      };
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    let text = "";
    try {
      text = await response.text();
    } catch (e) {
      text = "";
    }

    let data = null;
    if (text && text.trim().length > 0) {
      try {
        data = JSON.parse(text);
      } catch (parseErr) {
        console.warn(`[Parse Warning] Response body from ${url} is not valid JSON. Status: ${response.status}. Content-Type: ${contentType}. Body preview:`, text.slice(0, 150));
        data = null;
      }
    }

    if (!response.ok) {
      let errMsg = `Server returned HTTP ${response.status}`;
      if (data && (data.error || data.message)) {
        errMsg = data.error || data.message;
      } else if (text && text.trim().length > 0 && text.trim().length < 200 && !text.includes("<!DOCTYPE")) {
        errMsg = text.trim();
      } else if (response.status === 401) {
        errMsg = "Session expired or unauthorized. Please log in again.";
      } else if (response.status === 403) {
        errMsg = "Access forbidden. You do not have permission to perform this action.";
      } else if (response.status === 404) {
        errMsg = "Requested API endpoint was not found on the server.";
      } else if (response.status >= 500) {
        errMsg = "Backend server error. Check server logs.";
      }

      return {
        ok: false,
        status: response.status,
        contentType,
        data: data || { success: false, error: errMsg },
        error: errMsg,
      };
    }

    if (!data) {
      return {
        ok: true,
        status: response.status,
        contentType,
        data: {},
        error: null,
      };
    }

    return {
      ok: true,
      status: response.status,
      contentType,
      data: data,
      error: null,
    };
  }


  // ── UI Element References ──────────────────────────────────────────────────
  const scenarioSelect     = document.getElementById("scenario-select");
  const waveCanvas         = document.getElementById("wave-canvas");
  const visualizerOverlay  = document.getElementById("visualizer-overlay-text");

  const btnStart           = document.getElementById("btn-start");
  const btnStop            = document.getElementById("btn-stop");
  const btnUpload          = document.getElementById("btn-upload");
  const btnSaveTranscript  = document.getElementById("btn-save-transcript");
  const btnEditFields      = document.getElementById("btn-edit-fields");
  const btnExportPdf       = document.getElementById("btn-export-pdf");
  const btnProcessAi       = document.getElementById("btn-process-ai");
  const audioFileInput     = document.getElementById("audio-file-input");

  const recordingActivePill  = document.getElementById("recording-active-pill");
  const recordingStateLabel  = document.getElementById("recording-state-label");
  const durationDisplay      = document.getElementById("duration-display");
  const wordCountDisplay     = document.getElementById("word-count-display");
  const inputSourceDisplay   = document.getElementById("input-source-display");

  const transcriptContainer  = document.getElementById("transcript-container");
  const transcriptPlaceholder = document.getElementById("transcript-placeholder");
  const dialogueList         = document.getElementById("dialogue-list");

  // Patient detail fields
  const fieldName       = document.getElementById("field-name");
  const fieldAge        = document.getElementById("field-age");
  const fieldGender     = document.getElementById("field-gender");
  const fieldComplaint  = document.getElementById("field-complaint");
  const fieldSymptoms   = document.getElementById("field-symptoms");
  const fieldDuration   = document.getElementById("field-duration");
  const fieldMedicalHistory = document.getElementById("field-medical-history");
  const fieldSummary    = document.getElementById("field-summary");
  const fieldImpression = document.getElementById("field-impression");

  // New detailed/restored fields
  const fieldSeverity   = document.getElementById("field-severity");
  const fieldAllergies  = document.getElementById("field-allergies");
  const fieldPrevIllnesses = document.getElementById("field-prev-illnesses");
  const fieldCurrentMedications = document.getElementById("field-current-medications");
  const fieldKnownAllergies = document.getElementById("field-known-allergies");
  const fieldPastSurgeries = document.getElementById("field-past-surgeries");
  const fieldFamilyHistory = document.getElementById("field-family-history");
  const fieldDoctorNotes = document.getElementById("field-doctor-notes");
  const fieldFollowup = document.getElementById("field-followup");

  // Medication recommendations UI
  const medRecStatus = document.getElementById("med-rec-status");
  const medRecDisclaimer = document.getElementById("med-rec-disclaimer");
  const medRecList = document.getElementById("med-rec-list");
  const fieldMedicines = document.getElementById("field-medicines");

  // ── Patient information display (read-only) ────────────────────────────────
  // These update the visible .patient-info-card elements from the hidden fields.
  function updatePatientDisplayFields() {
    const setDisplay = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = (val && String(val).trim()) ? String(val).trim() : '—';
    };
    const patientIdEl = document.getElementById('field-patient-id');
    const patientPhoneEl = document.getElementById('field-patient-phone');
    setDisplay('patient-id-display',   patientIdEl   ? patientIdEl.value   : '');
    setDisplay('patient-name-display', fieldName     ? fieldName.value     : '');
    setDisplay('patient-age-display',  fieldAge      ? fieldAge.value      : '');
    setDisplay('patient-gender-display', fieldGender ? fieldGender.value   : '');
    setDisplay('patient-phone-display', patientPhoneEl ? patientPhoneEl.value : '');
  }

  // ── Medical History sub-field parser ──────────────────────────────────────
  // Parses the combined medical history text into the individual display fields.
  // Supports simple section parsing or plain text fallback.
  function parseMedicalHistoryIntoSubFields(rawText) {
    const el = (id) => document.getElementById(id);
    const setText = (id, val) => {
      const e = el(id);
      if (e) e.value = (val && String(val).trim()) ? String(val).trim() : '';
    };
    if (!rawText || !String(rawText).trim()) {
      // Clear all
      ['field-prev-illnesses','field-current-medications','field-known-allergies','field-past-surgeries','field-family-history'].forEach(id => setText(id, ''));
      return;
    }
    const text = String(rawText);
    // Try parsing known section labels
    const sections = {
      prevIllnesses:      '',
      currentMedications: '',
      knownAllergies:     '',
      pastSurgeries:      '',
      familyHistory:      '',
    };
    // Match common headings
    const sectionRe = /(?:Previous(?:\s+Illnesses?)?|Past(?:\s+(?:Medical\s+)?History)?)[:\s]+(.*?)(?=\n(?:Current(?:\s+Medications?)?|Known(?:\s+Allergies?)?|Past(?:\s+Surger(?:y|ies))?|Family(?:\s+History)?|$))/is;
    const medRe     = /Current(?:\s+Medications?)?[:\s]+(.*?)(?=\n(?:Known(?:\s+Allergies?)?|Past(?:\s+Surger(?:y|ies))?|Family(?:\s+History)?|$))/is;
    const allergyRe = /(?:Known\s+)?Allergies?[:\s]+(.*?)(?=\n(?:Past(?:\s+Surger(?:y|ies))?|Family(?:\s+History)?|$))/is;
    const surgeryRe = /Past(?:\s+Surger(?:y|ies))?[:\s]+(.*?)(?=\n(?:Family(?:\s+History)?|$))/is;
    const familyRe  = /Family(?:\s+History)?[:\s]+(.*?)(?=$)/is;

    const m1 = text.match(sectionRe);
    const m2 = text.match(medRe);
    const m3 = text.match(allergyRe);
    const m4 = text.match(surgeryRe);
    const m5 = text.match(familyRe);

    const hasAny = m1 || m2 || m3 || m4 || m5;
    if (hasAny) {
      setText('field-prev-illnesses',     m1 ? m1[1].trim() : '');
      setText('field-current-medications', m2 ? m2[1].trim() : '');
      setText('field-known-allergies',     m3 ? m3[1].trim() : '');
      setText('field-past-surgeries',      m4 ? m4[1].trim() : '');
      setText('field-family-history',      m5 ? m5[1].trim() : '');
    } else {
      // No sections found: put full text in Previous Illnesses
      setText('field-prev-illnesses',     text);
      setText('field-current-medications', '');
      setText('field-known-allergies',     '');
      setText('field-past-surgeries',      '');
      setText('field-family-history',      '');
    }
  }


  const insightsCard   = document.querySelector(".insights-card");
  const recordingCard  = document.querySelector(".recording-card");
  const dropzoneHint   = document.getElementById("dropzone-hint-box");

  // Timeline steps
  const timelineGlobalStatus = document.getElementById("timeline-global-status");
  const timelinePercentage   = document.getElementById("timeline-percentage");
  const timelineProgressFill = document.getElementById("timeline-progress-fill");
  const stepAudio      = document.getElementById("step-audio");
  const stepTranscript = document.getElementById("step-transcript");
  const stepExtraction = document.getElementById("step-extraction");
  const stepSummary    = document.getElementById("step-summary");

  const toastMessage   = document.getElementById("toast-message");

  // Debug panel elements
  const debugPanel       = document.getElementById("debug-panel");
  const debugToggle      = document.getElementById("debug-toggle");
  const debugContent     = document.getElementById("debug-content");
  const debugAudioFile   = document.getElementById("debug-audio-file");
  const debugAudioSize   = document.getElementById("debug-audio-size");
  const debugDuration    = document.getElementById("debug-duration");
  const debugLanguage    = document.getElementById("debug-language");
  const debugRawResponse = document.getElementById("debug-raw-response");

// ── App State ───────────────────────────────────────────────────────────────
  let isRecording           = false;
  let isEditing             = false;
  let pendingAIPatientData  = null;   // holds scenario data when scenario is selected
  let currentTranscriptText = "";     // raw transcript string from Whisper
  let currentUtterances = [];          // [{ speaker: 'Doctor'|'Patient', text: '...' }, ...]

  // Persistent current patient selected from New Consultation (or prefilled).
  // This is the single source of truth for patient identity throughout the
  // workflow: New Consultation -> Dashboard -> Save -> History -> Patients -> Report.
  let currentPatient = null;


  // Recording state
  let mediaRecorder        = null;
  let audioChunks          = [];
  let audioStream          = null;
  let recordingTimerInterval = null;
  let recordingSeconds       = 0;
  let recordingStartTime     = null;  // Date.now() when real recording started
  let isSimulatedRecording   = false; // true when mic is unavailable — we NO LONGER send silent WAV

  // Canvas / visualizer
  let animationFrameId = null;
  let canvasContext    = waveCanvas.getContext("2d");
  let audioContext     = null;
  let audioAnalyser    = null;
  let audioSourceNode  = null;
  let freqDataArray    = null;
  let waveOffset       = 0;

  // ── Minimal silent WAV blob (valid RIFF/WAVE, 1s 16kHz mono) ──────────────
  // Used only in simulated recording mode so the backend receives a valid audio file.
  function buildSilentWavBlob(durationSeconds = 3) {
    const sampleRate   = 16000;
    const numChannels  = 1;
    const bitsPerSamp  = 16;
    const numSamples   = sampleRate * durationSeconds;
    const dataSize     = numSamples * numChannels * (bitsPerSamp / 8);
    const buffer       = new ArrayBuffer(44 + dataSize);
    const view         = new DataView(buffer);
    function writeStr(off, str) { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); }
    writeStr(0,  "RIFF");
    view.setUint32(4,  36 + dataSize, true);
    writeStr(8,  "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1,  true);  // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSamp / 8), true);
    view.setUint16(32, numChannels * (bitsPerSamp / 8), true);
    view.setUint16(34, bitsPerSamp, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);
    // samples are all zero => silence
    return new Blob([buffer], { type: "audio/wav" });
  }

  // ── Canvas resize ──────────────────────────────────────────────────────────
  function resizeCanvas() {
    waveCanvas.width  = waveCanvas.parentElement.clientWidth;
    waveCanvas.height = waveCanvas.parentElement.clientHeight;
  }
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  // ── Debug toggle ──────────────────────────────────────────────────────────
  if (debugToggle) {
    debugToggle.addEventListener("click", () => {
      const isHidden = debugContent.classList.toggle("hidden");
      debugToggle.textContent = isHidden ? "▶ Show Debug Info" : "▼ Hide Debug Info";
    });
  }

  function updateDebugPanel(info) {
    if (!debugPanel) return;
    debugPanel.classList.remove("hidden");
    if (info.file)     debugAudioFile.textContent   = info.file;
    if (info.size_kb)  debugAudioSize.textContent   = info.size_kb + " KB";
    if (info.duration !== undefined && info.duration !== null)
      debugDuration.textContent = info.duration + "s";
    if (info.language) debugLanguage.textContent    = info.language;
    if (info.raw)      debugRawResponse.textContent = info.raw;
  }

  // ── Wave Visualizer ────────────────────────────────────────────────────────
  function renderWave() {
    animationFrameId = requestAnimationFrame(renderWave);
    const width = waveCanvas.width;
    const height = waveCanvas.height;

    // Background gradient
    const bg = canvasContext.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, "#090e1a");
    bg.addColorStop(1, "#111827");
    canvasContext.fillStyle = bg;
    canvasContext.fillRect(0, 0, width, height);

    if (isRecording) {
      // Grid lines
      canvasContext.strokeStyle = "rgba(59,130,246,0.05)";
      canvasContext.lineWidth   = 1;
      for (let x = 0; x < width; x += 30) {
        canvasContext.beginPath(); canvasContext.moveTo(x, 0); canvasContext.lineTo(x, height); canvasContext.stroke();
      }
      for (let y = 0; y < height; y += 30) {
        canvasContext.beginPath(); canvasContext.moveTo(0, y); canvasContext.lineTo(width, y); canvasContext.stroke();
      }

      waveOffset += 0.08;

      // Read real microphone amplitude
      let micAmplitude = 0;
      if (audioAnalyser && freqDataArray) {
        audioAnalyser.getByteTimeDomainData(freqDataArray);
        let maxVal = 128;
        for (let i = 0; i < freqDataArray.length; i++) {
          if (Math.abs(freqDataArray[i] - 128) > Math.abs(maxVal - 128)) maxVal = freqDataArray[i];
        }
        micAmplitude = Math.abs(maxVal - 128) / 128.0;
      }

      const waves = [
        { amplitude: 10 + micAmplitude * 80, frequency: 0.015, speed: 0.08,  color: "rgba(59,130,246,0.6)"  },
        { amplitude:  5 + micAmplitude * 50, frequency: 0.030, speed: -0.12, color: "rgba(14,165,233,0.7)"  },
        { amplitude:  2 + micAmplitude * 30, frequency: 0.045, speed: 0.05,  color: "rgba(20,184,166,0.8)"  },
      ];

      waves.forEach(w => {
        canvasContext.strokeStyle = w.color;
        canvasContext.shadowColor = w.color;
        canvasContext.shadowBlur  = 10;
        canvasContext.lineWidth   = 2.5;
        canvasContext.beginPath();
        for (let x = 0; x < width; x++) {
          const fade = Math.sin((x / width) * Math.PI);
          const y    = height / 2 + Math.sin(x * w.frequency + waveOffset * w.speed * 10) * w.amplitude * fade;
          x === 0 ? canvasContext.moveTo(x, y) : canvasContext.lineTo(x, y);
        }
        canvasContext.stroke();
      });
      canvasContext.shadowBlur = 0;
    } else {
      // Calm idle wave
      const t = Date.now() * 0.002;
      canvasContext.strokeStyle = "rgba(59,130,246,0.25)";
      canvasContext.shadowColor = "rgba(59,130,246,0.2)";
      canvasContext.shadowBlur  = 5;
      canvasContext.lineWidth   = 2;
      canvasContext.beginPath();
      for (let x = 0; x < width; x++) {
        const fade = Math.sin((x / width) * Math.PI);
        const y    = height / 2 + Math.sin(x * 0.008 + t) * 6 * fade;
        x === 0 ? canvasContext.moveTo(x, y) : canvasContext.lineTo(x, y);
      }
      canvasContext.stroke();
      canvasContext.shadowBlur = 0;
    }
  }
  renderWave();

  // ── Toast ──────────────────────────────────────────────────────────────────
  function showToast(message, duration = 3500) {
    toastMessage.textContent = message;
    toastMessage.classList.add("show");
    setTimeout(() => toastMessage.classList.remove("show"), duration);
  }

  // ── Timeline ───────────────────────────────────────────────────────────────
  function updateTimelineStep(el, state, statusText) {
    el.className = `timeline-step ${state}`;
    el.querySelector(".step-status").textContent = statusText;
  }

  function resetTimeline() {
    timelineGlobalStatus.textContent = "Ready";
    timelineGlobalStatus.className   = "timeline-status-indicator";
    timelinePercentage.textContent   = "0%";
    timelineProgressFill.style.width = "0%";
    [stepAudio, stepTranscript, stepExtraction, stepSummary].forEach(s => {
      s.className = "timeline-step pending";
      s.querySelector(".step-status").textContent = "Pending";
    });
  }

  function animateProgressFill(from, to, duration, callback) {
    const startTime = performance.now();
    function tick(now) {
      const pct = Math.min((now - startTime) / duration, 1);
      const val = Math.round(from + pct * (to - from));
      timelinePercentage.textContent   = `${val}%`;
      timelineProgressFill.style.width = `${val}%`;
      pct < 1 ? requestAnimationFrame(tick) : (callback && callback());
    }
    requestAnimationFrame(tick);
  }

  // ── Duration timer ─────────────────────────────────────────────────────────
  function startDurationTimer() {
    recordingSeconds = 0;
    durationDisplay.textContent = "00:00";
    recordingTimerInterval = setInterval(() => {
      recordingSeconds++;
      const m = String(Math.floor(recordingSeconds / 60)).padStart(2, "0");
      const s = String(recordingSeconds % 60).padStart(2, "0");
      durationDisplay.textContent = `${m}:${s}`;
    }, 1000);
  }

  function stopDurationTimer() {
    clearInterval(recordingTimerInterval);
    recordingTimerInterval = null;
  }

  // ── Reset dashboard ────────────────────────────────────────────────────────
  function resetDashboard() {
    stopDurationTimer();
    isRecording           = false;
    pendingAIPatientData  = null;

    currentTranscriptText = "";

    btnStart.disabled          = false;
    btnStop.disabled           = true;
    btnSaveTranscript.disabled = true;
    btnExportPdf.disabled      = true;
    btnProcessAi.disabled      = true;
    scenarioSelect.disabled    = false;
    scenarioSelect.value       = "";

    recordingActivePill.classList.add("hidden");
    visualizerOverlay.classList.remove("fade-out");

    durationDisplay.textContent   = "00:00";
    wordCountDisplay.textContent  = "0 words";
    inputSourceDisplay.textContent = "Standard Mic";

    // Clear transcript
    dialogueList.innerHTML = "";
    dialogueList.classList.add("hidden");
    transcriptPlaceholder.classList.remove("hidden");

// Preserve patient identity fields (Patient ID, Name, Age, Gender, Phone)
    // so a selected patient persists across recording/upload/AI processing.
    // Only clear medical + transcript state here.
    fieldComplaint.value  = "";
    fieldSymptoms.value   = "";
    fieldDuration.value   = "";
    fieldMedicalHistory.value = "";
    fieldSummary.value    = "Waiting for AI Analysis";
    fieldImpression.value = "Waiting for AI Analysis";

    // Clear new extended medical fields
    const _clearField = (id) => { const e = document.getElementById(id); if (e) e.value = ''; };
    _clearField('field-severity');
    _clearField('field-allergies');
    _clearField('field-prev-illnesses');
    _clearField('field-current-medications');
    _clearField('field-known-allergies');
    _clearField('field-past-surgeries');
    _clearField('field-family-history');
    _clearField('field-doctor-notes');
    _clearField('field-followup');


    // Hide debug panel
    if (debugPanel) debugPanel.classList.add("hidden");

    resetTimeline();
  }

  // ── Show transcript (chat-style conversation view with speaker turn detection) ─────────────────────────────
  function displayTranscript(text) {
    transcriptPlaceholder.classList.add("hidden");
    dialogueList.innerHTML = "";
    dialogueList.classList.remove("hidden");

    if (!text.trim()) {
      displayError("Empty transcript received.");
      return;
    }

    const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);

    // Detect if there are explicit speaker labels (e.g. "Doctor: Hello", "Patient: Hi")
    const hasExplicitSpeakers = lines.filter(line => {
      const parts = line.split(":");
      if (parts.length > 1) {
        const prefix = parts[0].trim();
        return prefix.length > 0 && prefix.length < 20 && !/\b(http|https|vitals|bp|hr|temp|spo2|time|date|symptoms|summary|impression|complaint)\b/i.test(prefix);
      }
      return false;
    }).length >= 2;

    let utterances = [];

    if (hasExplicitSpeakers) {
      // Parse dialogue with explicit speakers
      let currentSpeaker = "Doctor";
      for (let line of lines) {
        const colonIdx = line.indexOf(":");
        if (colonIdx !== -1 && colonIdx < 20) {
          const rawSpeaker = line.slice(0, colonIdx).trim();
          const content = line.slice(colonIdx + 1).trim();
          
          let speaker = "Patient";
          const lowerSpeaker = rawSpeaker.toLowerCase();
          if (lowerSpeaker.includes("doctor") || lowerSpeaker.includes("dr") || lowerSpeaker.includes("clinician") || lowerSpeaker.includes("physician")) {
            speaker = "Doctor";
          }
          currentSpeaker = speaker;
          utterances.push({ speaker, text: content });
        } else {
          // Append to last utterance
          if (utterances.length > 0) {
            utterances[utterances.length - 1].text += " " + line;
          } else {
            utterances.push({ speaker: currentSpeaker, text: line });
          }
        }
      }
    } else {
      // Heuristic speaker turn detection or fallback to sentence-on-new-line
      const cleanText = text.replace(/\s+/g, " ").trim();
      
      // Split into sentences using regex
      const sentenceRegex = /[^.!?]+[.!?]+(\s+|$)/g;
      const sentences = cleanText.match(sentenceRegex) || [cleanText];

      // Check if it looks like a conversation
      const lower = cleanText.toLowerCase();
      const questionCount = (cleanText.match(/\?/g) || []).length;
      const conversationalKeywords = [
        "hello", "hi", "good morning", "good afternoon",
        "brings you", "how can i help", "what seems to be", "thank you",
        "thanks", "yes", "no", "okay", "ok", "doctor", "doc", "well", "sure"
      ];
      let keywordMatches = 0;
      conversationalKeywords.forEach(word => {
        const regex = new RegExp(`\\b${word}\\b`, 'g');
        if (regex.test(lower)) keywordMatches++;
      });

      const isConv = (questionCount > 0 && keywordMatches > 0) || questionCount >= 2 || keywordMatches >= 3;

      if (isConv) {
        let lastSpeaker = null;
        for (let i = 0; i < sentences.length; i++) {
          const sentence = sentences[i].trim();
          if (!sentence) continue;

          const lowerSent = sentence.toLowerCase();
          const isQuestion = sentence.endsWith("?");
          const hasDoctorKeywords = /\b(what brings you|how can i|how are you|how is|let's|examine|ecg|blood pressure|take a look|breathe|cough for me|open your mouth|sit down|good morning|hello)\b/.test(lowerSent);
          const hasPatientKeywords = /\b(my name is|i am|i'm|i feel|i have|my chest|my knee|my head|coughing|hurts|pain|started|since|yesterday|ago|hours|days|weeks|months)\b/.test(lowerSent);

          let speaker = null;
          if (isQuestion || hasDoctorKeywords) {
            speaker = "Doctor";
          } else if (hasPatientKeywords) {
            speaker = "Patient";
          } else {
            // Alternate from last speaker, default to Doctor for first
            speaker = lastSpeaker === "Doctor" ? "Patient" : "Doctor";
          }

          lastSpeaker = speaker;
          utterances.push({ speaker, text: sentence });
        }
      } else {
        // Not a conversation (dictation mode)
        const block = document.createElement("div");
        block.className = "transcript-raw-block";
        
        let sentencesHtml = "";
        for (let sentence of sentences) {
          const trimmed = sentence.trim();
          if (trimmed) {
            sentencesHtml += `<div class="transcript-sentence">${escapeHtml(trimmed)}</div>`;
          }
        }

        block.innerHTML = `
          <div class="transcript-raw-meta">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
              <path d="M19 10v1a7 7 0 0 1-14 0v-1"/>
              <line x1="12" x2="12" y1="19" y2="22"/>
            </svg>
            <span>Whisper Transcript (Dictation Mode)</span>
          </div>
          <div class="transcript-raw-sentences">
            ${sentencesHtml}
          </div>
        `;
        dialogueList.appendChild(block);
      }
    }

    // Store utterances for doctor/patient separation
    currentUtterances = utterances;

    // Render bubbles for detected conversation utterances
    if (utterances.length > 0) {
      utterances.forEach(utt => {

        const bubble = document.createElement("div");
        bubble.className = `dialogue-bubble ${utt.speaker.toLowerCase()}`;
        
        const isDoctor = utt.speaker === "Doctor";
        const iconSvg = isDoctor 
          ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
               <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
               <circle cx="12" cy="7" r="4" />
             </svg>`
          : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
               <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
               <circle cx="12" cy="7" r="4" />
             </svg>`;

        bubble.innerHTML = `
          <div class="bubble-meta">
            ${iconSvg}
            <span>${utt.speaker}</span>
          </div>
          <div class="bubble-content">${escapeHtml(utt.text)}</div>
        `;
        dialogueList.appendChild(bubble);
      });
    }

    transcriptContainer.scrollTop = transcriptContainer.scrollHeight;

    // Update word count
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    wordCountDisplay.textContent = `${words} word${words !== 1 ? "s" : ""}`;
    currentTranscriptText = text;
  }

  function displayError(message) {
    transcriptPlaceholder.classList.add("hidden");
    dialogueList.innerHTML = "";
    dialogueList.classList.remove("hidden");

    const block = document.createElement("div");
    block.className = "transcript-error-block";
    block.innerHTML = `
      <div class="transcript-error-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
      </div>
      <div class="transcript-error-text">${escapeHtml(message)}</div>
    `;
    dialogueList.appendChild(block);
  }

  function escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // Map a /api/transcribe error payload to a safe, friendly user-facing message.
  // - Flask's @login_required returns HTTP 401 "unauthorized" when the session
  //   cookie was not accepted (not logged in / session expired).
  // - A Whisper/OpenAI provider auth error indicates a server config problem.
  // - Anything else is treated as a generic transcription failure.
  function friendlyTranscribeError(data, httpStatus) {
    const errStr = String((data && data.error) || "");
    const lower = errStr.toLowerCase();
    if (httpStatus === 401 || lower.indexOf("unauthorized") !== -1 || lower.indexOf("please log in") !== -1) {
      return "Session expired. Please sign in again.";
    }
    if (lower.indexOf("authentication failed") !== -1 || lower.indexOf("invalid api") !== -1 || lower.indexOf("api key") !== -1) {
      return "Whisper authentication failed. Please check the server configuration.";
    }
    return data && data.error ? "Whisper transcription failed: " + data.error : "Whisper transcription failed. Please try again.";
  }

  // ── START RECORDING ────────────────────────────────────────────────────────
  async function startRecording() {
    resetDashboard();

    // ── Diagnose why getUserMedia may be unavailable ──────────────────────────
    const micApiAvailable = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    if (!micApiAvailable) {
      // Chrome/Edge only expose navigator.mediaDevices in secure contexts:
      // https, localhost, or 127.0.0.1.  A file:// URL or remote HTTP will fail.
      if (window.isSecureContext === false) {
        showToast("❌ Microphone blocked: page must be served from localhost or HTTPS. Open http://localhost:5000 in Chrome.", 7000);
        console.error("[Mic] navigator.mediaDevices is unavailable because the page is in an insecure context (not https / localhost).");
      } else {
        showToast("❌ Microphone API not available in this browser. Please use Chrome/Edge and open via http://localhost:5000.", 7000);
        console.error("[Mic] navigator.mediaDevices.getUserMedia not found.");
      }

      // ── Simulated Recording Fallback ────────────────────────────────────────
      // Activates so the full workflow can still be verified without a physical mic.
      console.warn("[Audio] Falling back to Simulated Microphone mode.");
      isSimulatedRecording = true;
      isRecording          = true;
      btnStart.disabled    = true;
      btnStop.disabled     = false;
      scenarioSelect.disabled = true;
      recordingActivePill.classList.remove("hidden");
      recordingStateLabel.textContent = "Simulated Mic";
      inputSourceDisplay.textContent  = "Simulated Mic";
      visualizerOverlay.classList.add("fade-out");

      startDurationTimer();
      updateTimelineStep(stepAudio, "active", "Recording...");
      timelineGlobalStatus.textContent = "Capturing Audio...";
      timelineGlobalStatus.classList.add("processing");
      timelinePercentage.textContent   = "10%";
      timelineProgressFill.style.width = "10%";

      showToast("⚠️ No microphone — Simulated mode active. Click Stop to test the full workflow.", 6000);
      return;
    }

    // ── Real microphone recording ─────────────────────────────────────────────
    isSimulatedRecording = false;

    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      const reason = err.name === "NotAllowedError" ? "Permission denied — please click Allow in the browser prompt."
                   : err.name === "NotFoundError"   ? "No microphone device found."
                   : err.message;
      showToast(`❌ Microphone error: ${reason}`, 6000);
      console.error("[Mic] getUserMedia failed:", err);
      return;
    }

    // Connect to Web Audio API for visualizer amplitude
    audioContext    = new (window.AudioContext || window.webkitAudioContext)();
    audioAnalyser   = audioContext.createAnalyser();
    audioAnalyser.fftSize = 512;
    audioSourceNode = audioContext.createMediaStreamSource(audioStream);
    audioSourceNode.connect(audioAnalyser);
    freqDataArray   = new Uint8Array(audioAnalyser.frequencyBinCount);

    // Prefer audio/webm;codecs=opus (Chrome's native format — produces valid EBML WebM)
    const preferredMimeTypes = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
    ];
    let mimeType = preferredMimeTypes.find(m => MediaRecorder.isTypeSupported(m)) || "";
    console.log(`[Audio] MediaRecorder MIME type: "${mimeType || '(browser default)'}"`);

    audioChunks        = [];
    recordingStartTime = Date.now();
    mediaRecorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : {});

    mediaRecorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) {
        audioChunks.push(e.data);
        console.log(`[Recording] Chunk received: ${(e.data.size / 1024).toFixed(1)} KB  (total chunks: ${audioChunks.length})`);
      }
    };

    // timeslice=250ms: fire ondataavailable every 250 ms so chunks accumulate
    // throughout the recording, not just at stop().
    mediaRecorder.start(250);
    console.log(`[Recording] Started — MIME type: "${mediaRecorder.mimeType || mimeType || '(browser default)'}"`);

    isRecording = true;
    btnStart.disabled = true;
    btnStop.disabled  = false;
    scenarioSelect.disabled = true;
    recordingActivePill.classList.remove("hidden");
    recordingStateLabel.textContent = "Recording";
    visualizerOverlay.classList.add("fade-out");
    inputSourceDisplay.textContent = "Microphone";

    startDurationTimer();
    updateTimelineStep(stepAudio, "active", "Recording...");
    timelineGlobalStatus.textContent = "Capturing Audio...";
    timelineGlobalStatus.classList.add("processing");
    timelinePercentage.textContent   = "10%";
    timelineProgressFill.style.width = "10%";

    showToast("🎙️ Recording started — speak clearly into your microphone.");
  }

  // ── STOP RECORDING ─────────────────────────────────────────────────────────
  function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    stopDurationTimer();
    recordingActivePill.classList.add("hidden");
    visualizerOverlay.classList.remove("fade-out");

    // ── Simulated recording path ──────────────────────────────────────────────
    // FIX: Simulated mode used to send 3 seconds of SILENCE to Voxtral, which
    // always caused "I'm unable to transcribe audio content" failures.
    // Now we stop immediately with a clear user-facing error instead.
    if (isSimulatedRecording) {
      isSimulatedRecording = false;
      btnStart.disabled = false;
      btnStop.disabled  = true;
      console.warn("[Recording] Simulated mode stopped. Microphone API was unavailable — no real audio was captured.");
      updateTimelineStep(stepAudio, "completed", "Done");
      displayError(
        "Microphone not available. Please open the app at http://localhost:5000 in Chrome or Edge, " +
        "allow microphone permission, then try again."
      );
      resetRecordingButtons();
      return;
    }

    // ── Real recording path ───────────────────────────────────────────────────
    if (!mediaRecorder) return;

    console.log(`[Recording] Stopping… Total chunks so far: ${audioChunks.length}`);

    mediaRecorder.onstop = async () => {
      // Release mic tracks first so the OS indicator turns off
      if (audioStream) { audioStream.getTracks().forEach(t => t.stop()); audioStream = null; }
      if (audioContext) { audioContext.close(); audioContext = null; }
      audioAnalyser = null; freqDataArray = null;

      const mimeType  = mediaRecorder.mimeType || "audio/webm";
      const audioBlob = new Blob(audioChunks, { type: mimeType });
      const totalChunks = audioChunks.length;
      audioChunks = [];  // clear AFTER blob is created

      // Calculate wall-clock recording duration
      const wallClockMs = recordingStartTime ? (Date.now() - recordingStartTime) : 0;
      const wallClockSec = (wallClockMs / 1000).toFixed(1);

      console.log(`[Recording] Total chunks: ${totalChunks}`);
      console.log(`[Recording] Total blob size: ${(audioBlob.size / 1024).toFixed(1)} KB`);
      console.log(`[Recording] Blob type: ${mimeType}`);
      console.log(`[Recording] Recording duration: ${wallClockSec} seconds`);

      // Sanity check: for a 30-second recording at 32kbps Opus/WebM the blob
      // should be at least ~100 KB. If it's tiny relative to the recording
      // duration, warn loudly so it's visible in DevTools.
      const expectedMinKB = Math.max(1, wallClockMs / 1000 * 4); // ~4 KB/s minimum
      if (audioBlob.size / 1024 < expectedMinKB) {
        console.warn(
          `[Recording] ⚠️ Blob is suspiciously small (${(audioBlob.size/1024).toFixed(1)} KB) ` +
          `for a ${wallClockSec}s recording. Expected at least ${expectedMinKB.toFixed(0)} KB. ` +
          `Only ${totalChunks} chunk(s) were collected. This may indicate a premature stop.`
        );
      }

      if (audioBlob.size < 1000) {
        updateTimelineStep(stepAudio, "completed", "Done");
        displayError("Recording was too short or silent. Please speak for at least 2 seconds and try again.");
        resetRecordingButtons();
        return;
      }

      updateTimelineStep(stepAudio, "completed", "Done");
      updateTimelineStep(stepTranscript, "active", "Transcribing...");
      timelineGlobalStatus.textContent = "Transcribing with Voxtral...";
      btnStart.disabled = true;
      btnStop.disabled  = true;
      animateProgressFill(10, 48, 4000, null);

      // Derive file extension from the MIME type MediaRecorder actually used
      const ext = mimeType.includes("webm") ? "webm"
                : mimeType.includes("ogg")  ? "ogg"
                : mimeType.includes("mp4")  ? "mp4"
                : "webm";

      await sendAudioBlobToWhisper(audioBlob, `recording.${ext}`);
    };

    mediaRecorder.stop();
    showToast("⏳ Audio recorded. Transcribing with Voxtral...");
  }

  // ── Send audio blob to /api/transcribe ─────────────────────────────────────
  async function sendAudioBlobToWhisper(audioBlob, filename) {
    try {
      const formData = new FormData();
      formData.append("audio", audioBlob, filename);

      console.log(`[Whisper] Sending "${filename}" (${(audioBlob.size / 1024).toFixed(1)} KB) to /api/transcribe…`);
      const res = await safeFetchJson(`${API_BASE}/api/transcribe`, { method: "POST", body: formData });
      const data = res.data || {};
      console.log("[Whisper] Response:", data);
      console.log(`[TRANSCRIBE DEBUG] /api/transcribe response status=${res.status}`);

      if (data.debug) updateDebugPanel({ ...data.debug, raw: JSON.stringify(data, null, 2) });

      if (!res.ok || data.error) {
        const friendly = res.error || (data.error ? friendlyTranscribeError(data, res.status) : "Transcription failed.");
        updateTimelineStep(stepTranscript, "completed", "Done");
        animateProgressFill(48, 50, 300, null);
        timelineGlobalStatus.textContent = "Transcription Failed";
        timelineGlobalStatus.classList.remove("processing");
        timelinePercentage.textContent   = "50%";
        timelineProgressFill.style.width = "50%";
        displayError(friendly);
        showToast(`❌ ${friendly}`, 5000);
        resetRecordingButtons();
        return;
      }

      const transcript = data.transcript;
      animateProgressFill(48, 50, 300, () => {
        updateTimelineStep(stepTranscript, "completed", "Done");
        timelineGlobalStatus.textContent = "Transcript Generated";
        timelineGlobalStatus.classList.remove("processing");
        timelinePercentage.textContent   = "50%";
        timelineProgressFill.style.width = "50%";
        displayTranscript(transcript);
        btnSaveTranscript.disabled = false;
        btnProcessAi.disabled      = false;
        pendingAIPatientData       = { 
          _transcriptOnly: true,
          sarvam: data.sarvam || null,
          sarvamFailed: !data.sarvam,
        };
        resetRecordingButtons();

        showToast("✅ Whisper transcript ready. Click 'Process Transcript with AI'.");
      });

    } catch (err) {
      console.error("[Whisper] Error:", err);
      updateTimelineStep(stepTranscript, "completed", "Done");
      timelineGlobalStatus.textContent = "Error";
      timelineGlobalStatus.classList.remove("processing");
      timelinePercentage.textContent   = "50%";
      timelineProgressFill.style.width = "50%";
      displayError(`Could not complete transcription request:\n\n${err.message}`);
      showToast("❌ Could not connect to backend server.", 5000);
      resetRecordingButtons();
    }
  }

  function resetRecordingButtons() {
    btnStart.disabled           = false;
    btnStop.disabled            = true;
    scenarioSelect.disabled     = false;
    recordingActivePill.classList.add("hidden");
  }

  // ── PROCESS TRANSCRIPT WITH AI ─────────────────────────────────────────────
  // ── Consultation History (Feature 3) ────────────────────────────────────
  const CONSULT_HISTORY_KEY = "consultation_history_v1";
  const CLINICAL_REPORT_PAYLOAD_KEY = "clinical_report_payload_v1"; // existing report_preview.html key

  // Save Consultation (new)
  const btnSaveConsultation = document.getElementById("btn-save-consultation");
  const editingConsultationBadge = document.getElementById("editing-consultation-badge");

  let currentEditingConsultationId = null; // null => new save

  // Keep dashboard consultation id in sync with editing id
  function syncDashboardConsultationId() {
    updateDashboardConsultationId(currentEditingConsultationId);
  }


function getCurrentDashboardConsultationDraft() {
    const patientIdEl = document.getElementById("field-patient-id");
    const patientPhoneEl = document.getElementById("field-patient-phone");
    return {
      patientId: patientIdEl ? patientIdEl.value : "",
      patientPhone: patientPhoneEl ? patientPhoneEl.value : "",
      patientName: fieldName.value,
      age: fieldAge.value,
      gender: fieldGender.value,
      chiefComplaint: fieldComplaint.value,
      symptoms: fieldSymptoms.value,
      duration: fieldDuration.value,
      medicalHistory: fieldMedicalHistory.value,
      clinicalSummary: fieldSummary.value,
      clinicalImpression: fieldImpression.value,
      suggestedMedicinesRaw: fieldMedicines ? fieldMedicines.value : "[]",
      disclaimer:
        "AI-generated content is for informational purposes only and is not a substitute for professional medical advice.",
    };
  }

  function setEditingConsultationBadge(id) {
    if (!editingConsultationBadge) return;
    if (!id) {
      editingConsultationBadge.classList.add("hidden");
      editingConsultationBadge.textContent = "Editing Consultation: —";
      return;
    }
    editingConsultationBadge.classList.remove("hidden");
    editingConsultationBadge.textContent = `Editing Consultation: ${id}`;
  }

  function enableSaveConsultationButton() {
    if (!btnSaveConsultation) return;
    btnSaveConsultation.disabled = false;
    btnSaveConsultation.dataset.saved = "false";
    btnSaveConsultation.textContent = "💾 Save Consultation";
  }

  function markSaveAsCompleted() {
    if (!btnSaveConsultation) return;
    btnSaveConsultation.dataset.saved = "true";
    btnSaveConsultation.textContent = "✓ Saved";
    btnSaveConsultation.disabled = true;
  }

  function validateConsultationDraft(draft) {
    const required = [
      { k: "patientName", label: "Patient Name", v: draft.patientName },
      { k: "chiefComplaint", label: "Chief Complaint", v: draft.chiefComplaint },
      { k: "clinicalSummary", label: "Clinical Summary", v: draft.clinicalSummary },
      { k: "clinicalImpression", label: "Clinical Impression & Plan", v: draft.clinicalImpression },
    ];
    for (const r of required) {
      if (!String(r.v || "").trim()) return `${r.label} is required.`;
    }
    // Status requirement: store only if at least something meaningful exists
    const hasMeds = draft.suggestedMedicinesRaw && String(draft.suggestedMedicinesRaw).trim();
    const hasAI = draft.clinicalSummary || draft.clinicalImpression || hasMeds;
    if (!hasAI) return "No consultation content available to save.";
    return null;
  }

  function upsertConsultationInHistory({ consultationId, payload }) {
    const list = getConsultationHistory();
    const idx = list.findIndex(c => c && c.consultationId === consultationId);

    const nowIso = new Date().toISOString();
    const base = {
      consultationId,
      patientName: safeString(payload.patientName),
      age: safeString(payload.age),
      gender: safeString(payload.gender),
      dateTime: payload.dateTime ? new Date(payload.dateTime).toISOString() : nowIso,
      chiefComplaint: safeString(payload.chiefComplaint),
      symptoms: safeString(payload.symptoms),
      medicalHistory: safeString(payload.medicalHistory),
      duration: safeString(payload.duration),
      clinicalSummary: safeString(payload.clinicalSummary),
      clinicalImpression: safeString(payload.clinicalImpression),
suggestedMedicinesRaw: payload.suggestedMedicinesRaw ? String(payload.suggestedMedicinesRaw) : "[]",
      status: payload.status || "Completed",
      // Authenticated doctor identity persisted on the history record.
      doctorName: safeString(payload.doctorName),
      doctorRole: safeString(payload.doctorRole),
      specialization: safeString(payload.specialization),
      department: safeString(payload.department),
      createdByUserId: safeString(payload.createdByUserId),
      disclaimer: payload.disclaimer ||
        "AI-generated content is for informational purposes only and is not a substitute for professional medical advice.",
      updatedAt: nowIso,
    };

    if (idx >= 0) {
      // Preserve original createdAt + dateTime for ID stability.
      base.createdAt = list[idx].createdAt || base.updatedAt;
      base.dateTime = list[idx].dateTime || base.dateTime;
      list[idx] = { ...list[idx], ...base };
    } else {
      base.createdAt = nowIso;
      list.push(base);
    }

    saveConsultationHistory(list);
  }

// ── Authenticated doctor identity (single source of truth) ─────────────
  // The authenticated session user (set by auth.js in window.__authUser from
  // GET /api/auth/me) is the authoritative identity for consultation/report
  // ownership. Settings.doctorName is ONLY an application preference and must
  // never override the logged-in doctor.
  function getAuthenticatedDoctor() {
    const auth = window.__authUser && typeof window.__authUser === "object" ? window.__authUser : null;
    if (auth && auth.full_name) {
      return {
        doctorId: auth.user_id || "",
        doctorName: String(auth.full_name).trim(),
        doctorRole: (auth.role || "").trim(),
        specialization: (auth.specialization || "").trim(),
        email: auth.email || "",
      };
    }
    // Safe fallback: do NOT silently use Settings.doctorName — log a clear
    // diagnostic and return an explicit "unavailable" marker instead.
    console.warn("[Doctor Identity] Authenticated doctor unavailable; " +
      "doctor identity will not be fabricated from Settings.");
    return {
      doctorId: "",
      doctorName: "Authenticated doctor unavailable",
      doctorRole: "",
      specialization: "",
      email: "",
    };
  }

async function onClickSaveConsultation() {
    if (!btnSaveConsultation) return;
    if (btnSaveConsultation.disabled) return;

    const draft = getCurrentDashboardConsultationDraft();
    const validationError = validateConsultationDraft(draft);
    if (validationError) {
      showToast(`❌ ${validationError}`);
      return;
    }

// Always create a NEW consultation record on Save. Patient identity comes
    // from the persistent currentPatient (or the hidden dashboard fields), and
    // a fresh unique Consultation ID is generated each time.
    const consultationId = buildConsultationId();
    currentEditingConsultationId = null;

const settings = loadSettings();
    // Doctor identity comes from the AUTHENTICATED session user (single source
    // of truth). Settings.doctorName is only an application preference and must
    // never become the doctor of record for an authenticated consultation.
    const authDoctor = getAuthenticatedDoctor();
    const doctorName = authDoctor.doctorName;
    const doctorId = authDoctor.doctorId;
    const doctorRole = authDoctor.doctorRole;
    const specialization = authDoctor.specialization;
    // Hospital name may still come from application Settings (not a doctor identity).
    const hospitalName = settings && settings.hospitalName ? settings.hospitalName : "";
    // Department on the medical record maps to the authenticated doctor's
    // specialization, not the Settings department field.
    const department = specialization;

    const nowIso = new Date().toISOString();
    const consultationDate = nowIso;

// Ensure ALL required backend fields exist and are never null/undefined.
const payload = {
      consultation_id: consultationId || "",
      patient_id: draft.patientId ?? "",
      phone: draft.patientPhone ?? "",
      patient_name: draft.patientName ?? "",
      age: draft.age ?? "",
      gender: draft.gender ?? "",
      doctor_name: doctorName ?? "",
      doctor_role: doctorRole ?? "",
      specialization: specialization ?? "",
      created_by_user_id: doctorId ?? "",
      hospital_name: hospitalName ?? "",
      department: department ?? "",
      chief_complaint: draft.chiefComplaint ?? "",
      symptoms: draft.symptoms ?? "",
      duration: draft.duration ?? "",
      medical_history: draft.medicalHistory ?? "",
      clinical_summary: draft.clinicalSummary ?? "",
      clinical_impression: draft.clinicalImpression ?? "",
      suggested_medicines: draft.suggestedMedicinesRaw ?? "[]",
      transcript: currentTranscriptText ?? "",
      status: "Completed",
      consultation_date: consultationDate ?? new Date().toISOString(),
    };

    // Required by Task 7: log exact payload before fetch
    console.log("Save Consultation Payload:", payload);

    const postPayload = payload;

    btnSaveConsultation.disabled = true;

    try {
      const res = await safeFetchJson(`${API_BASE}/api/consultations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(postPayload),
      });

      const body = res.data;

      if (!res.ok) {
        const errMsg = res.error || (body && body.error ? body.error : `HTTP ${res.status}`);
        console.error("[Save Consultation] Failed:", res.status, body);
        showToast(`❌ ${errMsg}`, 6000);
        btnSaveConsultation.disabled = false;
        return;
      }

// Keep existing local session behavior unchanged for UI/history.
      // Carry the authenticated doctor identity onto the history record so the
      // UI (History/Details/Report) always reflects who actually authored it.
      upsertConsultationInHistory({
        consultationId,
        payload: {
          ...draft,
          dateTime: consultationDate,
          status: "Completed",
          doctorName: authDoctor.doctorName,
          doctorRole: authDoctor.doctorRole,
          specialization: authDoctor.specialization,
          createdByUserId: authDoctor.doctorId,
          department: specialization,
        },
      });

      showToast("Consultation Saved Successfully");
      markSaveAsCompleted();
      setEditingConsultationBadge(null);
      currentEditingConsultationId = null;
      syncDashboardConsultationId();

      // Return dashboard to read-only mode
      if (insightsCard) insightsCard.classList.remove("edit-mode-active");
      btnEditFields && btnEditFields.classList.remove("active");
      setEditingFieldsReadonly(true);

      // Refresh history: fetch from backend (no page refresh)
      fetchConsultationsHistoryFromApi().then(() => {
        renderConsultationHistory();
      });


    } catch (err) {
      console.error("[Save Consultation] Network error:", err);
      showToast("❌ Failed to save consultation. Please try again.", 6000);
      btnSaveConsultation.disabled = false;
    }
  }

  function setEditingFieldsReadonly(readonly) {
    const fields = [
      fieldName,
      fieldAge,
      fieldGender,
      fieldComplaint,
      fieldSymptoms,
      fieldDuration,
      fieldMedicalHistory,
      fieldSummary,
      fieldImpression,
      fieldMedicines,
      fieldSeverity,
      fieldAllergies,
      fieldPrevIllnesses,
      fieldCurrentMedications,
      fieldKnownAllergies,
      fieldPastSurgeries,
      fieldFamilyHistory,
      fieldDoctorNotes,
      fieldFollowup,
    ];
    fields.forEach(f => {
      if (!f) return;
      if (readonly) f.setAttribute("readonly", true);
      else f.removeAttribute("readonly");
    });
  }

  if (btnSaveConsultation) {
    btnSaveConsultation.addEventListener("click", onClickSaveConsultation);
  }

  function safeString(v) {
    if (v === null || v === undefined) return "";
    return String(v);
  }

  function normalizeConsultationsList(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(Boolean);
  }

  let consultationHistoryFromApi = [];

  async function fetchConsultationsHistoryFromApi() {
    try {
      const res = await safeFetchJson(`${API_BASE}/api/consultations`, { method: "GET" });
      if (!res.ok) throw new Error(res.error || `HTTP ${res.status}`);
      const data = res.data;

      console.log("Consultations fetched:", Array.isArray(data) ? data.length : 0);

      consultationHistoryFromApi = Array.isArray(data) ? data : [];
      return consultationHistoryFromApi;
    } catch (e) {
      consultationHistoryFromApi = [];
      return [];
    }
  }


  function saveConsultationHistory(list) {
    try {
      sessionStorage.setItem(CONSULT_HISTORY_KEY, JSON.stringify(normalizeConsultationsList(list)));
    } catch (e) {}
  }

  function getConsultationHistory() {
    // Prevent rendering "No consultations found" UI message here;
    // history UI already handles empty by simply not showing cards.

    // (History requirement says: if no consultations exist, show "No consultations found.";
    // but do NOT show it in this getter layer.)

    // Prefer backend data when available (history feature 3 requirement)
    if (Array.isArray(consultationHistoryFromApi) && consultationHistoryFromApi.length !== undefined) {
      return consultationHistoryFromApi;
    }
    try {
      const raw = sessionStorage.getItem(CONSULT_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return normalizeConsultationsList(parsed);
    } catch (e) {
      return [];
    }
  }


function buildConsultationId() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const datePrefix = `CONS-${y}${m}${d}-`;

    // Count how many consultations already exist today (from backend + session)
    // so the daily sequence is unique even when multiple saves happen in one day.
    const existing = getConsultationHistory() || [];
    const todayCount = existing.filter(c => {
      const id = (c && (c.consultationId || c.consultation_id)) || "";
      return String(id).startsWith(datePrefix);
    }).length;

    const seq = String(todayCount + 1).padStart(5, "0");
    return `${datePrefix}${seq}`;
  }

  function isSameLocalDate(a, b) {
    if (!a || !b) return false;
    const da = new Date(a);
    const db = new Date(b);
    return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
  }

  function buildDashboardReportPayloadFromConsultation(consultation) {
    if (!consultation) return null;

    // Support both snake_case (backend) and camelCase (history/UI)
    const c = consultation;

    const consultationId = c.consultationId ?? c.consultation_id ?? "";
    const generatedAtSrc = c.dateTime ?? c.consultation_date ?? c.generatedAt ?? "";

    const payload = {
      consultationId,

      clinicalVersion: 1,
      // keep generatedAt consistent with payload.generatedAt usage in report_preview
      generatedAt: generatedAtSrc ? new Date(generatedAtSrc).toISOString() : new Date().toISOString(),

patientName: c.patientName ?? c.patient_name ?? "",
      patientAge: c.age ?? c.age_years ?? c.patient_age ?? "",
      patientGender: c.gender ?? c.patient_gender ?? "",
      patientId: c.patientId ?? c.patient_id ?? "",
      patientPhone: c.patientPhone ?? c.phone ?? "",

      chiefComplaint: c.chiefComplaint ?? c.chief_complaint ?? "",
      symptoms: c.symptoms ?? "",
      duration: c.duration ?? "",
      medicalHistory: c.medicalHistory ?? c.medical_history ?? "",

      clinicalSummary: c.clinicalSummary ?? c.clinical_summary ?? "",
      clinicalImpression: c.clinicalImpression ?? c.clinical_impression ?? "",

suggestedMedicinesRaw: c.suggestedMedicinesRaw ?? c.suggested_medicines ?? "",

      transcript: c.transcript ?? "",

      // Doctor identity on the report comes from the consultation record itself
      // (set at save time from the authenticated session user). This ensures the
      // report always reflects who actually authored the consultation, never
      // the current Settings.doctorName.
      doctorName: c.doctorName ?? c.doctor_name ?? "",
      doctorRole: c.doctorRole ?? c.doctor_role ?? "",
      specialization: c.specialization ?? c.specialization ?? "",
      department: c.department ?? c.department ?? "",
      createdByUserId: c.createdByUserId ?? c.created_by_user_id ?? "",

      disclaimer: c.disclaimer ||
        "AI-generated content is for informational purposes only and is not a substitute for professional medical advice.",
    };

    return payload;
  }

  function setPayloadForReportPreview(consultation) {
    if (!consultation) return;
    const payload = buildDashboardReportPayloadFromConsultation(consultation);
    if (!payload) return;
    sessionStorage.setItem(CLINICAL_REPORT_PAYLOAD_KEY, JSON.stringify(payload));
  }


  function openReportForConsultation(consultation) {
    setPayloadForReportPreview(consultation);
    const w = window.open("report_preview.html", "_blank");
    // Track for best-effort live refresh after Settings save.
    try { window.__reportPreviewWindow = w; } catch (e) {}
  }


  function addConsultationToSessionHistoryIfEligible({
    consultationId,
    patientName,
    age,
    gender,
    dateTime,
    chiefComplaint,
    symptoms,
    medicalHistory,
    clinicalSummary,
    clinicalImpression,
    suggestedMedicinesRaw,
    duration,
  }) {
    // Only store completed consultations (status requirement)
    if (!clinicalSummary && !clinicalImpression && !suggestedMedicinesRaw) return;

    const consultation = {
      consultationId,
      patientName: safeString(patientName),
      age: safeString(age),
      gender: safeString(gender),
      dateTime: dateTime ? new Date(dateTime).toISOString() : new Date().toISOString(),
      chiefComplaint: safeString(chiefComplaint),
      symptoms: safeString(symptoms),
      medicalHistory: safeString(medicalHistory),
      clinicalSummary: safeString(clinicalSummary),
      clinicalImpression: safeString(clinicalImpression),
      suggestedMedicinesRaw: suggestedMedicinesRaw ? String(suggestedMedicinesRaw) : "",
      duration: safeString(duration),
      status: "Completed",
      createdAt: dateTime ? new Date(dateTime).toISOString() : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      // keep disclaimer optional; report_preview uses payload.disclaimer
      disclaimer:
        "AI-generated content is for informational purposes only and is not a substitute for professional medical advice.",
    };

    const list = getConsultationHistory();
    // De-dupe by consultationId
    if (consultationId && list.some(c => c && c.consultationId === consultationId)) return;
    list.push(consultation);
    saveConsultationHistory(list);
  }

  const dashboardConsultationIdEl = document.getElementById("dashboard-consultation-id");
  let currentDashboardConsultationId = null;

  function updateDashboardConsultationId(id) {
    currentDashboardConsultationId = id || null;
    if (dashboardConsultationIdEl) dashboardConsultationIdEl.textContent = id || "—";
  }

  updateDashboardConsultationId(null);

  function openConsultationDetailsModal(consultation) {
    if (!consultation) return;

    const modal = document.getElementById("consultation-details-modal");
    if (!modal) return;

    const setText = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v || "—";
    };
    const setContent = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v || "—";
    };

    // Normalize snake_case (backend) → camelCase (UI code expects camelCase-ish).
    // Use only the fetched consultation object to populate the modal.
    const normalize = (c) => {
      if (!c || typeof c !== "object") return {};
      return {
        consultationId: c.consultationId ?? c.consultation_id ?? "",
        patientName: c.patientName ?? c.patient_name ?? "",
        age: c.age ?? c.age ?? c.patient_age ?? c.age_years ?? "",
        gender: c.gender ?? c.gender ?? "",
        doctorName: c.doctorName ?? c.doctor_name ?? "",
        hospitalName: c.hospitalName ?? c.hospital_name ?? "",
        department: c.department ?? c.department ?? c.dept ?? c.department_name ?? "",
        chiefComplaint: c.chiefComplaint ?? c.chief_complaint ?? "",
        symptoms: c.symptoms ?? "",
        duration: c.duration ?? "",
        medicalHistory: c.medicalHistory ?? c.medical_history ?? "",
        clinicalSummary: c.clinicalSummary ?? c.clinical_summary ?? "",
        clinicalImpression: c.clinicalImpression ?? c.clinical_impression ?? "",
        suggestedMedicinesRaw: c.suggestedMedicinesRaw ?? c.suggested_medicines ?? "",
        transcript: c.transcript ?? "",
        consultationDate: c.consultationDate ?? c.consultation_date ?? c.dateTime ?? "",
        status: c.status ?? "Completed",
      };
    };

    const full = normalize(consultation);


    setText("details-consultation-id", full.consultationId || "—");
    setText("details-patient-name", full.patientName || "—");
    setText("details-patient-age", full.age || "—");
    setText("details-patient-gender", full.gender || "—");
    setContent("details-chief-complaint", full.chiefComplaint || "—");
    setContent("details-symptoms", full.symptoms || "—");
    setContent("details-medical-history", full.medicalHistory || "—");
    setContent("details-clinical-summary", full.clinicalSummary || "—");
    setContent("details-clinical-impression", full.clinicalImpression || "—");

    // Suggested medicines (use only fetched consultation)
    const medsRaw = full.suggestedMedicinesRaw || "";
    let medsText = "—";
    if (medsRaw) {
      if (String(medsRaw).trim().startsWith("[")) {
        try {
          const arr = JSON.parse(medsRaw);
          if (Array.isArray(arr) && arr.length) {
            medsText = arr.map(m => {
              const name = m && m.medicineName ? String(m.medicineName) : "(Not specified)";
              const purpose = m && m.purpose ? String(m.purpose) : "";
              return purpose ? `${name} — ${purpose}` : name;
            }).slice(0, 10).join("\n");
          }
        } catch (e) {}
      } else {
        medsText = String(medsRaw);
      }
    }
    setContent("details-suggested-medicines", medsText);

    // Use fetched doctor_name / department (if available) to populate modal.
    setText("details-doctor-name", full.doctorName || "—");
    setText("details-department", full.department || "—");

    // If medical disclaimer is disabled, hide related UI blocks in modal if present.
    // (No changes to report generation/disclaimer text; only UI visibility.)
    if (_detailsModalCurrentConsultation && modal) {
      // modal currently doesn't show disclaimer; report preview does.
    }

    const dt = full.consultationDate ? new Date(full.consultationDate) : null;
    const dtText = dt && !isNaN(dt.getTime()) ? dt.toLocaleString() : (full.consultationDate || "—");
    setText("details-date", dtText);

    // Wire button actions
    modal.dataset.consultationId = full.consultationId || "";
    updateDetailsModalButtonHandlers(full);

    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
  }

  function hideConsultationDetailsModal() {
    const modal = document.getElementById("consultation-details-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }

  function loadConsultationIntoDashboard(consultation) {
    if (!consultation) return;

    // Set stable editing id
    currentEditingConsultationId = consultation.consultationId || null;
    setEditingConsultationBadge(currentEditingConsultationId);

    // Ensure dashboard is in edit mode/read-only state per workflow
    setEditingFieldsReadonly(false);
    if (insightsCard) insightsCard.classList.add("edit-mode-active");
    btnEditFields && btnEditFields.classList.add("active");

    fieldName.value = consultation.patientName || "";
    fieldAge.value = consultation.age || "";
    fieldGender.value = consultation.gender || "";
    fieldComplaint.value = consultation.chiefComplaint || "";
    fieldSymptoms.value = consultation.symptoms || "";
    fieldDuration.value = consultation.duration || "";
    fieldMedicalHistory.value = consultation.medicalHistory || "";
    fieldSummary.value = consultation.clinicalSummary || "";
    fieldImpression.value = consultation.clinicalImpression || "";

    // Populate patient display cards
    updatePatientDisplayFields();

    // Parse medical history into sub-fields
    parseMedicalHistoryIntoSubFields(consultation.medicalHistory || '');

    // Populate extended clinical fields if present
    const _setExtField = (id, val) => { const e = document.getElementById(id); if (e) e.value = val || ''; };
    _setExtField('field-doctor-notes', consultation.doctorNotes || '');
    _setExtField('field-followup', consultation.followupAdvice || '');

    if (fieldMedicines) {
      fieldMedicines.value = consultation.suggestedMedicinesRaw ? String(consultation.suggestedMedicinesRaw) : "[]";
      // Persist medicines into list immediately
      try {
        const raw = (fieldMedicines && fieldMedicines.value) ? fieldMedicines.value : "[]";
        let parsed = null;
        if (String(raw).trim().startsWith("[")) parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          medRecList.innerHTML = "";
          parsed.slice(0, 10).forEach((r) => {
            const name = r && r.medicineName ? String(r.medicineName) : "(Not specified)";
            const purpose = r && r.purpose ? String(r.purpose) : "";
            const item = document.createElement("div");
            item.className = "med-rec-item";
          item.innerHTML = `
              <div class="med-rec-name">${escapeHtml(name)}</div>
              <div class="med-rec-purpose">${escapeHtml(purpose)}</div>
            `;
            medRecList.appendChild(item);
          });
        }
      } catch (e) {}
    }




    // Render medicines list UI based on stored medicines
    try {
      const raw = (fieldMedicines && fieldMedicines.value) ? fieldMedicines.value : "[]";
      let parsed = null;
      if (String(raw).trim().startsWith("[")) parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        medRecList.innerHTML = "";
        parsed.slice(0, 10).forEach((r) => {
          const name = r && r.medicineName ? String(r.medicineName) : "(Not specified)";
          const purpose = r && r.purpose ? String(r.purpose) : "";
          const item = document.createElement("div");
          item.className = "med-rec-item";
          item.innerHTML = `
            <div class="med-rec-name">${escapeHtml(name)}</div>
            <div class="med-rec-purpose">${escapeHtml(purpose)}</div>
          `;
          medRecList.appendChild(item);
        });
      }
    } catch (e) {}

    enableSaveConsultationButton();
    markSaveAsCompleted && (btnSaveConsultation.disabled = false);

    updateDashboardConsultationId(currentEditingConsultationId);
    hideConsultationDetailsModal();

    // Ensure history refresh state
    renderConsultationHistory();
  }

  let _detailsModalCurrentConsultation = null;
  function updateDetailsModalButtonHandlers(consultation) {
    _detailsModalCurrentConsultation = consultation;

    const btnView = document.getElementById("btn-details-view-report");
    const btnEdit = document.getElementById("btn-details-edit");
    const btnDel  = document.getElementById("btn-details-delete");

    if (btnView) {
      btnView.onclick = async () => {
        hideConsultationDetailsModal();

        try {
          const full = consultation;
          if (!full) {
            showToast("Unable to load consultation report.");
            return;
          }

          // Reuse EXACTLY the same payload builder as Dashboard export.
          // (setPayloadForReportPreview stores the same object into sessionStorage.)
          const payload = buildDashboardReportPayloadFromConsultation(full);
          console.log("History Report Payload:", payload);

          // Use the identical consultation object/payload for sessionStorage + report preview.
          sessionStorage.setItem(CLINICAL_REPORT_PAYLOAD_KEY, JSON.stringify(payload));
          window.open("report_preview.html", "_blank");
        } catch (e) {
          console.error("[View Report] failed:", e);
          showToast("Unable to load consultation report.");
        }
      };
    }



    if (btnEdit) {
      btnEdit.onclick = () => {
        loadConsultationIntoDashboard(consultation);
      };
    }

    if (btnDel) {
      btnDel.onclick = async () => {
        const settings = loadSettings();
        const ns = settings.notifications || defaultSettings.notifications;
        const confirmBeforeDelete = ns && ns.confirmBeforeDelete !== undefined ? !!ns.confirmBeforeDelete : true;
        const showSuccessMessages = ns && ns.showSuccessMessages !== undefined ? !!ns.showSuccessMessages : true;

        const ok = confirmBeforeDelete
          ? window.confirm(`Delete this consultation?\n\nConsultation ID: ${consultation.consultationId || "—"}`)
          : true;

        if (!ok) return;

        try {
          const consultation_id = consultation && consultation.consultationId ? consultation.consultationId : "";
          if (!consultation_id) throw new Error("Missing consultation_id");

          // Delete from SQLite via existing endpoint
          const delRes = await fetch(`${API_BASE}/api/consultations/${encodeURIComponent(consultation_id)}`, { method: "DELETE" });
          if (!delRes.ok) {
            let body = null;
            try { body = await delRes.json(); } catch (e) {}
            const errMsg = body && body.error ? body.error : `HTTP ${delRes.status}`;
            throw new Error(errMsg);
          }

          // if deleting currently edited consultation
          if (currentEditingConsultationId && currentEditingConsultationId === consultation.consultationId) {
            currentEditingConsultationId = null;
            setEditingConsultationBadge(null);
            updateDashboardConsultationId(null);
          }

          // Close modal and refresh history immediately
          hideConsultationDetailsModal();
          await fetchConsultationsHistoryFromApi();
          renderConsultationHistory();

          if (showSuccessMessages) showToast("Consultation Deleted Successfully");
        } catch (e) {
          console.error("[Consultation Delete] failed:", e);
          showToast("❌ Failed to delete consultation.", 6000);
        }
      };
    }
  }

  function renderConsultationHistory() {
    const historyListEl = document.getElementById("history-list");
    const detailsModalEl = document.getElementById("consultation-details-modal");

    const historyEmptyEl = document.getElementById("history-empty");
    const searchEl = document.getElementById("history-search");
    const filterBtns = document.querySelectorAll(".history-filter");

    if (!historyListEl || !historyEmptyEl || !searchEl || !filterBtns.length) return;

    const list = getConsultationHistory();

    // API returns snake_case; existing history cards expect camelCase.
    const consultations = (list || []).map((c) => ({
      consultationId: c.consultationId ?? c.consultation_id ?? "",
      patientName: c.patientName ?? c.patient_name ?? "",
      doctorName: c.doctorName ?? c.doctor_name ?? "",
      hospitalName: c.hospitalName ?? c.hospital_name ?? "",
      department: c.department ?? c.department ?? "",
      status: c.status ?? "Completed",
      dateTime: c.dateTime ?? c.consultation_date ?? new Date().toISOString(),
    }));

    let activeFilter = "all";
    filterBtns.forEach(b => {
      if (b.classList.contains("active")) activeFilter = b.getAttribute("data-filter") || "all";
    });

    const q = (searchEl.value || "").trim().toLowerCase();

    const today = new Date();

    const filtered = consultations
      .filter(c => c && c.status === "Completed")
      .filter(c => {
        if (activeFilter === "today") return isSameLocalDate(c.dateTime, today);
        if (activeFilter === "completed") return c.status === "Completed";
        return true;
      })
      .filter(c => {
        if (!q) return true;
        const name = (c.patientName || "").toLowerCase();
        const id = (c.consultationId || "").toLowerCase();
        return name.includes(q) || id.includes(q);
      })
      .sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());

    historyListEl.innerHTML = "";

    if (!filtered.length) {
      historyEmptyEl.classList.remove("hidden");
      return;
    }

    historyEmptyEl.classList.add("hidden");

    // --- Feature 3: redesigned cards + Details modal ---
    filtered.forEach((c) => {
      const card = document.createElement("div");
      card.className = "history-card";

      card.innerHTML = `
        <div class="history-card-compact">
          <div class="history-compact-id">${c.consultationId || "—"}</div>
          <div class="history-compact-patient">Patient: ${c.patientName || "—"}</div>
          <div class="history-compact-status">Status: ${c.status || "Completed"}</div>
          <div class="history-compact-actions">
            <button type="button" class="btn btn-primary btn-history-details" data-action="details" data-consultation-id="${c.consultationId}">Details</button>
          </div>
        </div>
      `;

      card.querySelector("[data-action='details']").addEventListener("click", async () => {
        const consultation_id = c.consultationId || "";
        console.log("Opening consultation:", consultation_id);

        try {
          const res = await fetch(`${API_BASE}/api/consultations/${encodeURIComponent(consultation_id)}`, { method: "GET" });
          const consultation = await res.json().catch(() => null);
          console.log("Consultation response:", consultation);

          if (!res.ok || !consultation) {
            showToast("Unable to load consultation.");
            return;
          }

          // Populate modal ONLY from the fetched consultation object.
          openConsultationDetailsModal(consultation);
        } catch (e) {
          console.error("[Consultation Details] failed:", e);
          showToast("Unable to load consultation.");
        }
      });

      historyListEl.appendChild(card);
    });

  }

  // Populate history UI + wire search/filter (does not affect recording/AI flow)
  function initConsultationHistoryUI() {
    const searchEl = document.getElementById("history-search");

    // Load history from backend when the page/view opens.
    // (Only when the history UI exists.)
    fetchConsultationsHistoryFromApi().then(() => {
      renderConsultationHistory();
    });


    const filterBtns = document.querySelectorAll(".history-filter");

    if (!searchEl || !filterBtns.length) return;

    const historyEmptyEl = document.getElementById("history-empty");
    if (historyEmptyEl) historyEmptyEl.classList.add("hidden");

    filterBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        filterBtns.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        renderConsultationHistory();
      });
    });

    searchEl.addEventListener("input", () => {
      renderConsultationHistory();
    });

    renderConsultationHistory();
  }

  initConsultationHistoryUI();

  btnProcessAi.addEventListener("click", async () => {
    const transcript = currentTranscriptText.trim();
    if (!transcript) {
      showToast("❌ No transcript available to analyze.");
      return;
    }


    // Split doctor vs patient utterances using the same heuristics used to render the bubbles.
    const doctorUtterances = (currentUtterances || []).filter(u => u.speaker === "Doctor").map(u => u.text);
    const patientUtterances = (currentUtterances || []).filter(u => u.speaker === "Patient").map(u => u.text);

    btnProcessAi.disabled = true;


    updateTimelineStep(stepExtraction, "active", "Extracting...");
    timelineGlobalStatus.textContent = "Sending to AI...";
    timelineGlobalStatus.classList.add("processing");

    console.log("[GPT] Sending transcript for analysis...");

    // ── Prefer Sarvam result from /api/transcribe (best-effort) ──
    if (pendingAIPatientData && pendingAIPatientData.sarvam && !pendingAIPatientData.sarvamFailed) {
      const sarvam = pendingAIPatientData.sarvam || {};
      console.log("Sarvam result:", sarvam);
      animateProgressFill(50, 75, 800, () => {
        updateTimelineStep(stepExtraction, "completed", "Done");

        console.log("Using Sarvam result", sarvam);

        // Populate fields from Sarvam (snake_case schema from server.py)
        fieldComplaint.value = sarvam.chief_complaint || "";
        fieldSymptoms.value  = sarvam.symptoms || "";
        fieldDuration.value  = sarvam.duration || "";
        fieldMedicalHistory.value = sarvam.medical_history || "";

        // Parse medical history into sub-fields
        parseMedicalHistoryIntoSubFields(sarvam.medical_history || '');

        // Populate severity and allergies if available
        const _setSarvamField = (id, val) => { const e = document.getElementById(id); if (e) e.value = val || ''; };
        _setSarvamField('field-severity', sarvam.severity || '');
        _setSarvamField('field-allergies', sarvam.allergies || '');

        const clinicalImpression = sarvam.clinical_impression || "";
        const clinicalSummary = sarvam.clinical_summary || "";
        const medicineRecs = sarvam.recommended_medicines || "";

        fieldSummary.value = clinicalSummary || "No summary generated.";


        // Impression/Plan textarea
        fieldImpression.value = (clinicalImpression && clinicalImpression.trim())
          ? clinicalImpression
          : "";
        const clinicalPlan = sarvam.clinical_plan || "";
        if (clinicalPlan && clinicalPlan.trim()) {
          fieldImpression.value = fieldImpression.value
            ? (fieldImpression.value + "\n\nClinical Plan:\n" + clinicalPlan)
            : ("Clinical Plan:\n" + clinicalPlan);
        }
        if (medicineRecs && medicineRecs.trim()) {
          fieldImpression.value = fieldImpression.value
            ? (fieldImpression.value + "\n\nMedicine Recommendations:\n" + medicineRecs)
            : ("Medicine Recommendations:\n" + medicineRecs);
        }

        // Highlight filled fields
        [fieldComplaint, fieldSymptoms, fieldDuration, fieldMedicalHistory].forEach(el => {
          el.style.backgroundColor = "rgba(37,99,235,0.08)";
          setTimeout(() => el.style.backgroundColor = "", 800);
        });

        animateProgressFill(75, 100, 900, () => {
          updateTimelineStep(stepSummary, "completed", "Done");

          [fieldSummary, fieldImpression].forEach(el => {
            el.style.backgroundColor = "rgba(13,148,136,0.08)";
            setTimeout(() => el.style.backgroundColor = "", 800);
          });

          // Use extracted symptoms/summary/medicalHistory for medication recommendations.
          try {
            const symptoms = (sarvam.symptoms || "").toString();
            const duration = (sarvam.duration || "").toString();
            const clinicalSummary = (fieldSummary.value || "").toString();
            const medicalHistory = (sarvam.medical_history || "").toString();


            if (fieldMedicines) fieldMedicines.value = "[]";
            medRecStatus.textContent = "Analyzing for medication suggestions...";
            medRecList.innerHTML = "";
            if (medRecDisclaimer) medRecDisclaimer.style.display = "none";

            safeFetchJson(`${API_BASE}/api/medication_recommendations`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                symptoms,
                duration,
                clinicalSummary,
                medicalHistory,
              }),
            })
              .then((res) => {
                const payload = res.data || {};
                if (medRecDisclaimer) medRecDisclaimer.style.display = "block";
                if (!res.ok || !payload || payload.error) {
                  medRecStatus.textContent = "Please consult a healthcare professional.";
                  return;
                }

                const uncertain = !!payload.uncertain;
                const recs = Array.isArray(payload.recommendations) ? payload.recommendations : [];

                if (uncertain || recs.length === 0) {
                  medRecStatus.textContent = "Please consult a healthcare professional.";
                  if (fieldMedicines) fieldMedicines.value = "[]";
                  return;
                }

                medRecStatus.textContent = "AI-generated suggestions (review carefully):";

                if (fieldMedicines) {
                  const serializable = recs.slice(0, 10).map(r => ({
                    medicineName: r && r.medicineName ? String(r.medicineName) : "(Not specified)",
                    purpose: r && r.purpose ? String(r.purpose) : "",
                  }));
                  fieldMedicines.value = JSON.stringify(serializable, null, 2);
                }

                recs.slice(0, 5).forEach((r) => {
                  const name = r && r.medicineName ? String(r.medicineName) : "(Not specified)";
                  const purpose = r && r.purpose ? String(r.purpose) : "";

                  const item = document.createElement("div");
                  item.className = "med-rec-item";
                  item.innerHTML = `
                    <div class="med-rec-name">${escapeHtml(name)}</div>
                    <div class="med-rec-purpose">${escapeHtml(purpose)}</div>
                  `;
                  medRecList.appendChild(item);
                });
              })
              .catch((err) => {
                console.error("[MedRec] Error:", err);
                medRecStatus.textContent = "Please consult a healthcare professional.";
              });
          } catch (e) {
            console.error("[MedRec] Unexpected error:", e);
            medRecStatus.textContent = "Please consult a healthcare professional.";
          }

          timelineGlobalStatus.textContent = "Analysis Completed";
          timelineGlobalStatus.className   = "timeline-status-indicator completed";
          btnExportPdf.disabled = false;

          // Do NOT auto-save consultations after AI processing.
          // Doctor must explicitly click "💾 Save Consultation".
          enableSaveConsultationButton();

          showToast("✅ AI clinical analysis complete. Review fields and click '💾 Save Consultation'.");
        });
      });
      return;
    }


    // ── Fallback to existing extraction logic ──

    try {
      const res = await safeFetchJson(`${API_BASE}/api/analyze_conversation`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          transcript,
          doctorUtterances,
          patientUtterances,
        }),
      });

      const data = res.data || {};
      console.log("[GPT] /api/analyze_conversation response:", data);

      // Determine source used by backend (Sarvam/Ollama/Rule-based)
      const backendSource = (() => {
        if (data && data._source) return data._source;
        if (data && (data.patient_name || data.chief_complaint || data.clinical_impression)) return "Sarvam (inferred)";
        return "Unknown";
      })();

      console.log(`[GPT] analyze_conversation backend source: ${backendSource}`);

      if (!res.ok || data.error) {
        const errMsg = res.error || data.error || "AI Analysis Failed";
        showToast(`❌ AI Analysis Error: ${errMsg}`, 5000);
        timelineGlobalStatus.textContent = "Analysis Failed";
        timelineGlobalStatus.classList.remove("processing");
        btnProcessAi.disabled = false;
        return;
      }


      // Animate through extraction and summary steps
      animateProgressFill(50, 75, 1500, () => {
        updateTimelineStep(stepExtraction, "completed", "Done");

// Populate medical fields only. Patient demographics (Name/Age/Gender)
        // are preserved from the New Consultation selection and are never
        // overwritten by AI extraction.
        fieldComplaint.value = data.chiefComplaint || data.chief_complaint || "";
        fieldSymptoms.value  = data.symptoms     || "";
        fieldDuration.value  = data.duration     || "";
        fieldMedicalHistory.value = data.medicalHistory || data.medical_history || "";

        // Parse medical history into sub-fields
        parseMedicalHistoryIntoSubFields(data.medicalHistory || data.medical_history || '');

        // Populate severity and allergies if available
        const _setFallbackField = (id, val) => { const e = document.getElementById(id); if (e) e.value = val || ''; };
        _setFallbackField('field-severity', data.severity || '');
        _setFallbackField('field-allergies', data.allergies || '');


        // Highlight filled fields
        [fieldComplaint, fieldSymptoms, fieldDuration, fieldMedicalHistory].forEach(el => {
          el.style.backgroundColor = "rgba(37,99,235,0.08)";
          setTimeout(() => el.style.backgroundColor = "", 800);
        });


        updateTimelineStep(stepSummary, "active", "Summarizing...");

        animateProgressFill(75, 100, 1500, () => {
          updateTimelineStep(stepSummary, "completed", "Done");

          fieldSummary.value    = data.clinicalSummary || data.clinical_summary || "No summary generated.";
          fieldImpression.value = (data.clinicalImpression || data.clinical_impression || "").trim()
            ? (data.clinicalImpression || data.clinical_impression)
            : ((data.symptoms && data.symptoms.trim())
                ? `Clinical Impression:\nPossible clinical interpretation based on symptoms and extracted information.\n\nPlan:\n* Maintain hydration\n* Take adequate rest\n* Monitor symptoms\n* Consult a physician if symptoms worsen or do not improve` 
                : "No impression generated.");


          [fieldSummary, fieldImpression].forEach(el => {
            el.style.backgroundColor = "rgba(13,148,136,0.08)";
            setTimeout(() => el.style.backgroundColor = "", 800);
          });

          // ── Medication recommendations (additional module; runs after clinical summary) ──
          try {
            const symptoms = (data.symptoms || "").toString();

            const duration = (data.duration || "").toString();
            const clinicalSummary = (data.clinicalSummary || data.clinical_summary || "").toString();
            const medicalHistory = (data.medicalHistory || data.medical_history || "").toString();

            // Default storage keeps medicines editable even if AI fails.
            if (fieldMedicines) fieldMedicines.value = "[]";


            medRecStatus.textContent = "Analyzing for medication suggestions...";
            medRecList.innerHTML = "";
            if (medRecDisclaimer) medRecDisclaimer.style.display = "none";

            safeFetchJson(`${API_BASE}/api/medication_recommendations`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                symptoms,
                duration,
                clinicalSummary,
                medicalHistory,
              }),
            })
              .then((res) => {
                const payload = res.data || {};
                // Always show disclaimer once we have any response
                if (medRecDisclaimer) medRecDisclaimer.style.display = "block";

                if (!res.ok || !payload || payload.error) {
                  medRecStatus.textContent = "Please consult a healthcare professional.";
                  return;
                }

                const uncertain = !!payload.uncertain;
                const recs = Array.isArray(payload.recommendations) ? payload.recommendations : [];

                if (uncertain || recs.length === 0) {
                  medRecStatus.textContent = "Please consult a healthcare professional.";
                  if (fieldMedicines) fieldMedicines.value = "[]";
                  return;
                }


                medRecStatus.textContent = "AI-generated suggestions (review carefully):";

                // Persist medicines into editable storage for edit-mode
                if (fieldMedicines) {
                  const serializable = recs.slice(0, 10).map(r => ({
                    medicineName: r && r.medicineName ? String(r.medicineName) : "(Not specified)",
                    purpose: r && r.purpose ? String(r.purpose) : "",
                  }));
                  fieldMedicines.value = JSON.stringify(serializable, null, 2);
                }

                recs.slice(0, 5).forEach((r) => {

                  const name = r && r.medicineName ? String(r.medicineName) : "(Not specified)";
                  const purpose = r && r.purpose ? String(r.purpose) : "";

                  const item = document.createElement("div");
                  item.className = "med-rec-item";
                  item.innerHTML = `
                    <div class="med-rec-name">${escapeHtml(name)}</div>
                    <div class="med-rec-purpose">${escapeHtml(purpose)}</div>
                  `;
                  medRecList.appendChild(item);
                });
              })
              .catch((err) => {
                console.error("[MedRec] Error:", err);
                medRecStatus.textContent = "Please consult a healthcare professional.";
              });
          } catch (e) {
            console.error("[MedRec] Unexpected error:", e);
            medRecStatus.textContent = "Please consult a healthcare professional.";
          }

          timelineGlobalStatus.textContent = "Analysis Completed";

          timelineGlobalStatus.className   = "timeline-status-indicator completed";
          btnExportPdf.disabled = false;

          // Do NOT auto-save consultations after AI processing.
          // Doctor must explicitly click "💾 Save Consultation".
          enableSaveConsultationButton();

          showToast("✅ AI clinical analysis complete. Review fields and click '💾 Save Consultation'.");
        });
      });

    } catch (err) {

      console.error("[GPT] Network error:", err);
      showToast(`❌ Could not reach backend. Is server.py running?\n${err.message}`, 5000);
      btnProcessAi.disabled = false;
      timelineGlobalStatus.classList.remove("processing");
    }
  });

  // ── DEMO SCENARIO (dropdown) ───────────────────────────────────────────────
  // Scenarios show the pre-written transcript for reference ONLY.
  // No patient data is populated. User must still click "Process with AI".
  scenarioSelect.addEventListener("change", e => {
    const id = e.target.value;
    if (!id) return;

    const scenario = typeof CLINICAL_SCENARIOS !== "undefined"
      ? CLINICAL_SCENARIOS.find(s => s.id === id)
      : null;

    if (!scenario) return;

    resetDashboard();
    scenarioSelect.value = id; // keep selection after reset

    showToast(`📋 Loaded demo scenario: ${scenario.patientName}`);

    // Display the scenario transcript as reference text
    const combined = scenario.transcript.map(t => `${t.speaker}: ${t.text}`).join("\n\n");
    displayTranscript(combined);

    // Set mock duration
    const mockDurations = { cardiology: "02:45", pediatrics: "03:15", orthopedics: "02:10" };
    durationDisplay.textContent = mockDurations[id] || "02:30";

    // Mark steps 1 & 2 as done
    updateTimelineStep(stepAudio, "completed", "Done");
    updateTimelineStep(stepTranscript, "completed", "Done");
    timelineGlobalStatus.textContent = "Transcript Generated";
    timelinePercentage.textContent   = "50%";
    timelineProgressFill.style.width = "50%";

    // Store the scenario data for AI analysis
    pendingAIPatientData  = scenario;
    currentTranscriptText = combined;
    btnSaveTranscript.disabled = false;
    btnProcessAi.disabled      = false;
  });

  // ── UPLOAD AUDIO FILE ─────────────────────────────────────────────────────
  btnUpload.addEventListener("click", () => audioFileInput.click());

  audioFileInput.addEventListener("change", async e => {
    const file = e.target.files[0];
    if (!file) return;
    audioFileInput.value = "";
    await sendAudioFileForTranscription(file);
  });

  recordingCard.addEventListener("dragover", e => {
    e.preventDefault();
    dropzoneHint.classList.add("active");
  });
  dropzoneHint.addEventListener("dragleave", e => {
    e.preventDefault();
    dropzoneHint.classList.remove("active");
  });
  dropzoneHint.addEventListener("drop", async e => {
    e.preventDefault();
    dropzoneHint.classList.remove("active");
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith("audio/")) {
      await sendAudioFileForTranscription(file);
    } else {
      showToast("❌ Please drop an audio file (MP3, WAV, M4A, WebM).");
    }
  });

  async function sendAudioFileForTranscription(file) {
    resetDashboard();
    inputSourceDisplay.textContent = file.name.length > 18 ? file.name.slice(0, 15) + "..." : file.name;
    showToast(`📂 Sending "${file.name}" to Whisper...`);

    updateTimelineStep(stepAudio, "completed", "Uploaded");
    updateTimelineStep(stepTranscript, "active", "Transcribing...");
    timelineGlobalStatus.textContent = "Transcribing with Whisper...";
    timelineGlobalStatus.classList.add("processing");

    animateProgressFill(0, 48, 4000, null);

    try {
      const formData = new FormData();
      formData.append("audio", file, file.name);

      const res = await safeFetchJson(`${API_BASE}/api/transcribe`, { method: "POST", body: formData });
      const data = res.data || {};
      console.log("[Whisper] File upload response:", data);
      console.log(`[TRANSCRIBE DEBUG] /api/transcribe (upload) response status=${res.status}`);

      if (data.debug) updateDebugPanel({ ...data.debug, raw: JSON.stringify(data, null, 2) });

      if (!res.ok || data.error) {
        const friendly = res.error || (data.error ? friendlyTranscribeError(data, res.status) : "Transcription failed.");
        displayError(friendly);
        showToast(`❌ ${friendly}`, 5000);
        updateTimelineStep(stepTranscript, "completed", "Done");
        timelineGlobalStatus.textContent = "Transcription Failed";
        timelineGlobalStatus.classList.remove("processing");
        timelinePercentage.textContent   = "50%";
        timelineProgressFill.style.width = "50%";
        return;
      }

      animateProgressFill(48, 50, 300, () => {
        updateTimelineStep(stepTranscript, "completed", "Done");
        timelineGlobalStatus.textContent = "Transcript Generated";
        timelineGlobalStatus.classList.remove("processing");
        timelinePercentage.textContent   = "50%";
        timelineProgressFill.style.width = "50%";

        displayTranscript(data.transcript);
        btnSaveTranscript.disabled = false;
        btnProcessAi.disabled      = false;
        pendingAIPatientData       = { 
          _transcriptOnly: true,
          sarvam: data.sarvam || null,
          sarvamFailed: !data.sarvam,
        };
        showToast("✅ File transcribed. Review and click 'Process Transcript with AI'.");

      });
    } catch (err) {
      displayError(`Transcription error: ${err.message}\n\nMake sure server.py is running on port 5000.`);
      showToast("❌ Could not connect to backend server.", 5000);
    }
  }

  // ── SAVE TRANSCRIPT ────────────────────────────────────────────────────────
  btnSaveTranscript.addEventListener("click", () => {
    if (!currentTranscriptText) return;
    const content = [
      "AI CLINICAL ASSISTANT — WHISPER TRANSCRIPT",
      `Date: ${new Date().toLocaleDateString()}`,
      `Duration: ${durationDisplay.textContent}`,
      `Words: ${wordCountDisplay.textContent}`,
      "─".repeat(50),
      "",
      currentTranscriptText,
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `transcript_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("💾 Transcript saved.");
  });

  // ── EDIT FIELDS TOGGLE ─────────────────────────────────────────────────────
  btnEditFields.addEventListener("click", () => {
    const editing = insightsCard.classList.toggle("edit-mode-active");

    // Editable fields (extracted + derived cards)
    const fields = [
      fieldName,
      fieldAge,
      fieldGender,
      fieldComplaint,
      fieldSymptoms,
      fieldDuration,
      fieldMedicalHistory,
      fieldSummary,
      fieldImpression,
      fieldMedicines,
      fieldSeverity,
      fieldAllergies,
      fieldPrevIllnesses,
      fieldCurrentMedications,
      fieldKnownAllergies,
      fieldPastSurgeries,
      fieldFamilyHistory,
      fieldDoctorNotes,
      fieldFollowup,
    ];

    if (editing) {
      fields.forEach(f => f && f.removeAttribute("readonly"));
      btnEditFields.classList.add("active");
      btnEditFields.querySelector("span").textContent = "Save Changes";
      showToast("✏️ Edit mode enabled.");
    } else {
      // Reassemble medical history subfields into fieldMedicalHistory hidden value before save
      if (fieldMedicalHistory) {
        const parts = [];
        if (fieldPrevIllnesses && fieldPrevIllnesses.value.trim()) {
          parts.push(`Previous Illnesses: ${fieldPrevIllnesses.value.trim()}`);
        }
        if (fieldCurrentMedications && fieldCurrentMedications.value.trim()) {
          parts.push(`Current Medications: ${fieldCurrentMedications.value.trim()}`);
        }
        if (fieldKnownAllergies && fieldKnownAllergies.value.trim()) {
          parts.push(`Known Allergies: ${fieldKnownAllergies.value.trim()}`);
        }
        if (fieldPastSurgeries && fieldPastSurgeries.value.trim()) {
          parts.push(`Past Surgeries: ${fieldPastSurgeries.value.trim()}`);
        }
        if (fieldFamilyHistory && fieldFamilyHistory.value.trim()) {
          parts.push(`Family History: ${fieldFamilyHistory.value.trim()}`);
        }
        fieldMedicalHistory.value = parts.join("\n");
      }

      // Check fields and populate "No information available" default fallback if left blank
      const checkAndSetFallback = (el) => {
        if (el && !el.value.trim()) {
          el.value = ""; // keep empty, placeholder in CSS/HTML handles display or we can set it
        }
      };
      [fieldSeverity, fieldAllergies, fieldPrevIllnesses, fieldCurrentMedications, fieldKnownAllergies, fieldPastSurgeries, fieldFamilyHistory, fieldDoctorNotes, fieldFollowup].forEach(checkAndSetFallback);

      // Persist changes into UI cards
      // Medicines textarea stores JSON: [{medicineName, purpose}, ...] OR plain text
      try {
        const raw = (fieldMedicines.value || "").trim();
        let parsed = null;
        if (raw.startsWith("[")) {
          parsed = JSON.parse(raw);
        }
        if (Array.isArray(parsed)) {
          medRecList.innerHTML = "";
          parsed.slice(0, 10).forEach((r) => {
            const name = r && r.medicineName ? String(r.medicineName) : "(Not specified)";
            const purpose = r && r.purpose ? String(r.purpose) : "";

            const item = document.createElement("div");
            item.className = "med-rec-item";
            item.innerHTML = `
              <div class="med-rec-name">${escapeHtml(name)}</div>
              <div class="med-rec-purpose">${escapeHtml(purpose)}</div>
            `;
            medRecList.appendChild(item);
          });
          // If user manually emptied list, keep disclaimer visible
          if (medRecList.children.length === 0) {
            medRecStatus.textContent = "Please consult a healthcare professional.";
          }
        } else if (raw) {
          // Plain text fallback
          medRecList.innerHTML = "";
          const item = document.createElement("div");
          item.className = "med-rec-item";
          item.innerHTML = `
            <div class="med-rec-name">Custom medicines</div>
            <div class="med-rec-purpose">${escapeHtml(raw)}</div>
          `;
          medRecList.appendChild(item);
        }
      } catch (e) {
        console.error("[Edit] medicines parse error:", e);
      }

      fields.forEach(f => f && f.setAttribute("readonly", true));
      insightsCard.classList.remove("edit-mode-active");
      btnEditFields.classList.remove("active");
      btnEditFields.querySelector("span").textContent = "Edit Fields";
      showToast("💾 Changes saved.");
    }
  });


  // ── EXPORT REPORT ─────────────────────────────────────────────────────────
  btnExportPdf.addEventListener("click", () => {
    const payload = {
      clinicalVersion: 1,
      generatedAt: new Date().toISOString(),

patientName: fieldName.value || "",
      patientAge: fieldAge.value || "",
      patientGender: fieldGender.value || "",
      patientId: (document.getElementById("field-patient-id") ? document.getElementById("field-patient-id").value : ""),
      patientPhone: (document.getElementById("field-patient-phone") ? document.getElementById("field-patient-phone").value : ""),

      chiefComplaint: fieldComplaint.value || "",
      symptoms: fieldSymptoms.value || "",
      duration: fieldDuration.value || "",
      medicalHistory: fieldMedicalHistory.value || "",

      clinicalSummary: fieldSummary.value || "",
      clinicalImpression: fieldImpression.value || "",
      doctorNotes: fieldDoctorNotes ? fieldDoctorNotes.value : "",
      followupAdvice: fieldFollowup ? fieldFollowup.value : "",

// May be JSON string (from AI) OR plain text (user edit)
      suggestedMedicinesRaw: (fieldMedicines && fieldMedicines.value) ? fieldMedicines.value : "",

      // Doctor identity comes from the AUTHENTICATED session user (single source
      // of truth). Settings.doctorName must never override it on the report.
      doctorName: (function () {
        const d = getAuthenticatedDoctor();
        return d && d.doctorName ? d.doctorName : "";
      })(),
      doctorRole: (function () {
        const d = getAuthenticatedDoctor();
        return d && d.doctorRole ? d.doctorRole : "";
      })(),
      specialization: (function () {
        const d = getAuthenticatedDoctor();
        return d && d.specialization ? d.specialization : "";
      })(),
      department: (function () {
        const d = getAuthenticatedDoctor();
        return d && d.specialization ? d.specialization : "";
      })(),
      createdByUserId: (function () {
        const d = getAuthenticatedDoctor();
        return d && d.doctorId ? d.doctorId : "";
      })(),

      disclaimer:
        "AI-generated content is for informational purposes only and is not a substitute for professional medical advice.",
    };

    console.log("Dashboard Report Payload:", payload);

    sessionStorage.setItem(CLINICAL_REPORT_PAYLOAD_KEY, JSON.stringify(payload));
    window.open("report_preview.html", "_blank");
  });


  // ── Button wiring ──────────────────────────────────────────────────────────
  btnStart.addEventListener("click", startRecording);
  btnStop.addEventListener("click", stopRecording);

  // Initial state for Save Consultation button
  if (typeof enableSaveConsultationButton === "function") {
    if (btnSaveConsultation) {
      btnSaveConsultation.disabled = true;
      btnSaveConsultation.textContent = "💾 Save Consultation";
      btnSaveConsultation.dataset.saved = "false";
    }
  }

  // If Save Consultation is currently enabled (post-AI), ensure history UI is wired.
  // ── Consult Details modal wiring (Feature 3) ─────────────────────────────
  (function wireConsultationDetailsModal() {
    const modal = document.getElementById("consultation-details-modal");
    if (!modal) return;

    // overlay is optional
    const overlay = modal.querySelector("[data-action='close-modal']");
    if (overlay) overlay.addEventListener("click", hideConsultationDetailsModal);


    // Close handlers
    const closeBtns = modal.querySelectorAll("[data-action='close-modal']");
    closeBtns.forEach(b => {
      b.addEventListener("click", hideConsultationDetailsModal);
    });

    // escape key
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") hideConsultationDetailsModal();
    });
  })();

  // ── Settings (Feature 4) ─────────────────────────────────────────────────
  const SETTINGS_KEY = "app_settings_v1";
  // Settings schema is stored in localStorage under SETTINGS_KEY.
  // IMPORTANT: Do not touch Whisper/Recording/Upload/AI/report generation logic.
  const defaultSettings = {
    // 🏥 Hospital Information (defaults intentionally empty; user-provided)
    hospitalName: "",
    doctorName: "",
    department: "",

    // 👨‍⚕️ Consultation Preferences
    language: "en", // en | hi | te
    defaultConsultationType: "General Medicine",
    enableMedicationRecommendations: true,
    showMedicalDisclaimer: true,


    // 📄 Report Settings
    report: {
      showHospitalName: true,
      showDoctorName: true,
      showDepartment: true,
      showConsultationId: true,
      includeDateTimeOnReport: true,
    },

    // 🔔 Notifications
    notifications: {
      showSuccessMessages: true,
      confirmBeforeDelete: true,
    },

    // UI theme (kept for existing functionality)
    theme: "light",
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...defaultSettings };
      const parsed = JSON.parse(raw);
      const merged = { ...defaultSettings, ...parsed };
      // Ensure nested objects are always present
      merged.report = { ...defaultSettings.report, ...(merged.report || {}) };
      merged.notifications = { ...defaultSettings.notifications, ...(merged.notifications || {}) };
      return merged;
    } catch (e) {
      return { ...defaultSettings };
    }
  }


  function saveSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {}
  }

    function applyTheme(theme) {
    document.body.classList.toggle("theme-dark", theme === "dark");
  }

  // ── Dashboard header (Doctor/Hospital/Department) ─────────────────────
  // Task: remove hardcoded header text and populate from GET /api/settings.
  const clinicianNameEl = document.querySelector(".clinician-info .clinician-name");
  const clinicianRoleEl = document.querySelector(".clinician-info .clinician-role");
  const dashboardHospitalEl = document.getElementById("dashboard-hospital-name");
  const clinicianAvatarPhotoEl = document.getElementById("clinician-photo");

  function getAvatarInitials(name) {
    const s = String(name || "").trim();
    if (!s) return "";
    const parts = s.split(/\s+/).filter(Boolean);
    const letters = parts.slice(0, 2).map(p => p[0]).join("");
    return letters.toUpperCase();
  }

function updateDashboardHeaderFromSettings(settings) {
    // Doctor Name / Role come from the AUTHENTICATED session user (single source
    // of truth), never from Settings.doctorName / Settings.department. Settings
    // only drive the hospital name shown in the header.
    const authDoctor = getAuthenticatedDoctor();
    const doctorName = authDoctor.doctorName;
    const department = authDoctor.specialization;
    const hospitalName = settings && settings.hospitalName ? String(settings.hospitalName).trim() : "";

    if (clinicianNameEl) {
      clinicianNameEl.textContent = doctorName;
    }
    if (clinicianRoleEl) {
      clinicianRoleEl.textContent = department;
    }
    if (dashboardHospitalEl && hospitalName) {
      dashboardHospitalEl.textContent = hospitalName;
    }

    // If avatar photo exists, update its alt text.
    if (clinicianAvatarPhotoEl && doctorName) {
      clinicianAvatarPhotoEl.alt = doctorName;
    }

    console.log("Dashboard header updated (authenticated doctor)");
  }



  function getSettings() {
    return loadSettings();
  }

  function getReportSettings(settings) {
    return (settings && settings.report) ? settings.report : (loadSettings().report || {});
  }

  function getNotificationSettings(settings) {
    return (settings && settings.notifications) ? settings.notifications : (loadSettings().notifications || {});
  }

  function renderSettingsForm(settings) {
    const get = (id) => document.getElementById(id);

    // 🏥 Hospital Information
    const hospitalNameEl = get("setting-hospital-name");
    const doctorNameEl = get("setting-doctor-name");
    const departmentEl = get("setting-department");

    if (hospitalNameEl) hospitalNameEl.value = settings.hospitalName || "";
    if (doctorNameEl) doctorNameEl.value = settings.doctorName || "";
    if (departmentEl) departmentEl.value = settings.department || "";


    // 👨‍⚕️ Consultation Preferences
    const languageEl = get("setting-language");
    const defaultConsultationTypeEl = get("setting-default-consultation-type");

    if (languageEl) languageEl.value = settings.language || "en";
    if (defaultConsultationTypeEl) defaultConsultationTypeEl.value = settings.defaultConsultationType || "";

    const c = (id, v) => {
      const el = get(id);
      if (el) el.checked = !!v;
    };

    c("setting-enable-med-suggestions", settings.enableMedicationRecommendations);
    c("setting-show-medical-disclaimer", settings.showMedicalDisclaimer);

    // 📄 Report Settings
    const rs = settings.report || {};
    c("setting-report-hospital-name", rs.showHospitalName);
    c("setting-report-doctor-name", rs.showDoctorName);
    c("setting-report-department", rs.showDepartment);
    c("setting-report-consultation-id", rs.showConsultationId);
    c("setting-report-include-date-time", rs.includeDateTimeOnReport);

    // 🔔 Notifications
    const ns = settings.notifications || {};
    c("setting-notif-show-success", ns.showSuccessMessages);
    c("setting-notif-confirm-before-delete", ns.confirmBeforeDelete);

    // keep theme working (optional)
    const themeEl = get("setting-theme");
    if (themeEl) themeEl.value = settings.theme || "light";
  }

  function readSettingsForm() {
    const s = loadSettings();
    const get = (id) => document.getElementById(id);

    // 🏥 Hospital Information
    const hospitalNameEl = get("setting-hospital-name");
    const doctorNameEl = get("setting-doctor-name");
    const departmentEl = get("setting-department");

    if (hospitalNameEl) s.hospitalName = hospitalNameEl.value;
    if (doctorNameEl) s.doctorName = doctorNameEl.value;
    if (departmentEl) s.department = departmentEl.value;

    // 👨‍⚕️ Consultation Preferences
    const languageEl = get("setting-language");
    const defaultConsultationTypeEl = get("setting-default-consultation-type");

    if (languageEl) s.language = languageEl.value;
    if (defaultConsultationTypeEl) s.defaultConsultationType = defaultConsultationTypeEl.value;

    const chk = (id) => {
      const el = get(id);
      return el ? !!el.checked : false;
    };

    s.enableMedicationRecommendations = chk("setting-enable-med-suggestions");
    s.showMedicalDisclaimer = chk("setting-show-medical-disclaimer");

    // 📄 Report Settings
    if (!s.report) s.report = { ...defaultSettings.report };
    s.report.showHospitalName = chk("setting-report-hospital-name");
    s.report.showDoctorName = chk("setting-report-doctor-name");
    s.report.showDepartment = chk("setting-report-department");
    s.report.showConsultationId = chk("setting-report-consultation-id");
    s.report.includeDateTimeOnReport = chk("setting-report-include-date-time");

    // 🔔 Notifications
    if (!s.notifications) s.notifications = { ...defaultSettings.notifications };
    s.notifications.showSuccessMessages = chk("setting-notif-show-success");
    s.notifications.confirmBeforeDelete = chk("setting-notif-confirm-before-delete");

    // theme optional
    const themeEl = get("setting-theme");
    if (themeEl) s.theme = themeEl.value;

    return s;
  }

  // ── Load backend persisted UI settings from /api/settings ─────────────────
  // Required by Task 5: on startup, load doctor/hospital/department from backend
  // and display them on the dashboard.
  async function loadSettingsFromBackendBestEffort() {
    try {
      const res = await safeFetchJson(`${API_BASE}/api/settings`, { method: "GET" });
      if (!res.ok) return null;
      const data = res.data;
      if (!data) return null;
      const settings = data.settings || {};
      if (settings && typeof settings === "object") {
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch (e) {}
        return settings;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  // ── Settings UI init ──────────────────────────────────────────────────────
  (function initSettings() {
    const form = document.getElementById("settings-form");
    if (!form) return;

    const applyNext = (settings) => {
      const next = settings && typeof settings === "object" ? { ...defaultSettings, ...settings } : loadSettings();
      renderSettingsForm(next);
      applyTheme(next.theme);
    };

    // 1) Prefer backend settings (Task 5)
    // 2) Fall back to localStorage defaults if backend unavailable
    loadSettingsFromBackendBestEffort().then((backendSettings) => {
      const next = backendSettings || loadSettings();
      applyNext(next);
      console.log("Settings loaded:", next);
      // Immediately update dashboard header from backend settings.
      try { updateDashboardHeaderFromSettings(next); } catch (e) {}

      // Update modal/dashboard dependent labels immediately.
      try { applySettingsToUI(loadSettings()); } catch (e) {}
    });


// Prepare settings-dependent UI function used throughout the file.
    // Doctor/Department come from the AUTHENTICATED session user (single source
    // of truth), never from Settings.doctorName. Settings only drive non-identity
    // preferences (hospital name, theme, report toggles, etc.).
    function applySettingsToUI(nextSettings) {
      const setText = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (v && String(v).trim()) ? String(v) : "—";
      };
      const authDoctor = getAuthenticatedDoctor();
      setText("details-doctor-name", authDoctor.doctorName);
      setText("details-department", authDoctor.specialization);
    }

    // expose for other local calls inside this closure
    window.__applySettingsToUI = applySettingsToUI;

    const settings = loadSettings();
    applyNext(settings);

    const btnSave = document.getElementById("btn-save-settings");
    const btnReset = document.getElementById("btn-reset-settings");

function applySettingsToUI(nextSettings) {
      // Update settings-driven doctor/department/hospital text wherever UI exists.

      // Consultation Details modal
      const modal = document.getElementById("consultation-details-modal");
      if (modal && !modal.classList.contains("hidden") && _detailsModalCurrentConsultation) {
        openConsultationDetailsModal(_detailsModalCurrentConsultation);
      }

      // Update any dashboard labels that may exist
      const setText = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (v && String(v).trim()) ? String(v) : "—";
      };

      // Doctor/Department come from the AUTHENTICATED session user (single
      // source of truth), never from Settings.doctorName / Settings.department.
      const authDoctor = getAuthenticatedDoctor();
      setText("details-doctor-name", authDoctor.doctorName);
      setText("details-department", authDoctor.specialization);

      // (No extra dashboard section updates needed; inputs already show the saved values.)

      // Report Preview: best-effort refresh if the preview window is still open
      try {
        if (window.__reportPreviewWindow && !window.__reportPreviewWindow.closed) {
          window.__reportPreviewWindow.location.reload();
        }
      } catch (e) {}
    }



    function rerenderSettingsDependentUi() {
      const next = loadSettings();
      applySettingsToUI(next);
    }


    if (btnSave) {
      btnSave.addEventListener("click", async () => {
        // Read required fields from the Settings form inputs
        const doctorName = document.getElementById("setting-doctor-name")?.value || "";
        const hospitalName = document.getElementById("setting-hospital-name")?.value || "";
        const department = document.getElementById("setting-department")?.value || "";

        // Build the payload to match backend expectations (store as-is in sqlite app_settings->value)
        const payload = {
          ...readSettingsForm(),
          doctorName,
          hospitalName,
          department,
        };

        // Keep current behavior of localStorage theme/report prefs etc.
        // (Backend will also persist the same payload.)
        try {
          saveSettings(payload);
        } catch (e) {}

        applyTheme(payload.theme);

        // IMPORTANT: Do not clear fields on failure; just attempt save.
        btnSave.disabled = true;
        const prevBtnText = btnSave.textContent;
        try {
          const res = await safeFetchJson(`${API_BASE}/api/settings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ settings: payload }),
          });

          if (!res.ok) {
            throw new Error(res.error || `HTTP ${res.status}`);
          }

          if (payload.notifications && payload.notifications.showSuccessMessages) {
            showToast("Settings Saved Successfully");
          }

          const getRes = await safeFetchJson(`${API_BASE}/api/settings`, {
            method: "GET",
          });
          if (!getRes.ok) {
            throw new Error(getRes.error || `GET /api/settings failed (HTTP ${getRes.status})`);
          }
          const data = getRes.data;
          const settingsFromDb = data && data.settings ? data.settings : {};

          // Render UI based on fresh backend values
          renderSettingsForm({ ...defaultSettings, ...(settingsFromDb || {}) });
          applyTheme((settingsFromDb || {}).theme || payload.theme);
          applySettingsToUI(settingsFromDb || payload);

          // Immediately update dashboard header without page refresh.
          try {
            updateDashboardHeaderFromSettings(settingsFromDb || payload);
          } catch (e) {}

          // Debug: required by Task 7 (temporary)
          console.log("Dashboard header updated");
          rerenderSettingsDependentUi();
        } catch (err) {

          console.error("[Settings] Save failed:", err);
          showToast(`❌ Failed to save settings. ${err && err.message ? err.message : "Please try again."}`, 5000);
        } finally {
          btnSave.disabled = false;
          btnSave.textContent = prevBtnText;
        }
      });

    }

    if (btnReset) {
      btnReset.addEventListener("click", () => {
        saveSettings({ ...defaultSettings });
        const next = loadSettings();
        renderSettingsForm(next);
        applyTheme(next.theme);

        if (next.notifications && next.notifications.showSuccessMessages) {
          showToast("↺ Reset Settings done.");
        }

        rerenderSettingsDependentUi();
      });
    }

    // Clear Consultation History
    const btnClearHistory = document.getElementById("btn-clear-history");
    if (btnClearHistory) {
      btnClearHistory.addEventListener("click", () => {
        const settings = loadSettings();
        const ns = settings.notifications || defaultSettings.notifications;
        const showSuccessMessages = ns && ns.showSuccessMessages !== undefined ? !!ns.showSuccessMessages : true;

        // keep delete-confirm behavior separate: still confirm for safety
        const ok = window.confirm("Clear all consultation history? This cannot be undone.");
        if (!ok) return;

        try {
          sessionStorage.setItem(CONSULT_HISTORY_KEY, JSON.stringify([]));
        } catch (e) {}

        // Refresh UI
        renderConsultationHistory && renderConsultationHistory();

        if (showSuccessMessages) showToast("🗑 Consultation history cleared.");
      });
    }
  })();

// Ensure dashboard consultation id reflects current editing consultation
  syncDashboardConsultationId();

  // Initial history render
  if (typeof renderConsultationHistory === "function") renderConsultationHistory();

  // ══════════════════════════════════════════════════════════════════════
  // NEW CONSULTATION PAGE (patient intake step only)
  // ──────────────────────────────────────────────────────────────────────
  // This page ONLY prepares a consultation. Recording / AI / Save remain
  // on the Dashboard. Do NOT duplicate the Dashboard workflow here.
  // ══════════════════════════════════════════════════════════════════════
  (function initNewConsultation() {
    const searchInput   = document.getElementById("nc-patient-search");
    const searchResults = document.getElementById("nc-search-results");
    const searchHint    = document.getElementById("nc-search-hint");

    const nameInput   = document.getElementById("nc-patient-name");
    const ageInput    = document.getElementById("nc-patient-age");
    const genderInput = document.getElementById("nc-patient-gender");
    const phoneInput  = document.getElementById("nc-patient-phone");

    const selectedBanner = document.getElementById("nc-selected-banner");
    const selectedNameEl = document.getElementById("nc-selected-name");
    const selectedMetaEl = document.getElementById("nc-selected-meta");
    const clearSelectionBtn = document.getElementById("nc-clear-selection");
    const continueBtn   = document.getElementById("nc-continue-btn");

// Track the currently selected patient (from search) or null (new patient).
    let selectedPatient = null;
    let searchDebounceTimer = null;

    // ── Continue button state ──────────────────────────────────────────
    function updateContinueState() {
      if (!continueBtn) return;
      if (selectedPatient) {
        continueBtn.disabled = false;
        return;
      }
      const name = (nameInput ? nameInput.value : "").trim();
      const age = (ageInput ? ageInput.value : "").trim();
      const gender = (genderInput ? genderInput.value : "").trim();
      if (name && age && gender) {
        continueBtn.disabled = false;
      } else {
        continueBtn.disabled = true;
      }
    }

    // ── Reset page state ────────────────────────────────────────────────
    function resetNewConsultation() {
      selectedPatient = null;
      if (searchInput) searchInput.value = "";
      if (searchResults) searchResults.innerHTML = "";
      if (searchHint) searchHint.textContent = "Type at least 2 characters to search by Patient Name, Patient ID, or Phone Number. Or add a new patient below.";
      if (nameInput) nameInput.value = "";
      if (ageInput) ageInput.value = "";
      if (genderInput) genderInput.value = "";
      if (phoneInput) phoneInput.value = "";
      if (selectedBanner) selectedBanner.classList.add("hidden");
      if (selectedNameEl) selectedNameEl.textContent = "—";
      if (selectedMetaEl) selectedMetaEl.textContent = "—";
      updateContinueState();
    }

    // ── Search existing patients ───────────────────────────────────────
    function renderSearchResults(patients) {
      if (!searchResults) return;
      searchResults.innerHTML = "";

if (!patients || !patients.length) {
        if (searchHint) searchHint.textContent = "No matching patient found. You can create a new patient below.";
        return;
      }

      if (searchHint) searchHint.textContent = "";
      patients.forEach(p => {
        const item = document.createElement("div");
        item.className = "nc-search-result";
        item.innerHTML = `
          <div class="nc-result-avatar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </div>
<div class="nc-result-info">
            <div class="nc-result-name">${escapeHtml(p.name || "Unnamed")}</div>
            <div class="nc-result-meta">${escapeHtml(p.patient_id || "")} · ${escapeHtml(p.age || "—")} · ${escapeHtml(p.gender || "—")}</div>
            <div class="nc-result-phone">📞 ${escapeHtml(p.phone || "—")}</div>
          </div>
          <button type="button" class="btn btn-outline-small nc-result-select">Select</button>
        `;
        item.querySelector(".nc-result-select").addEventListener("click", () => {
          selectExistingPatient(p);
          if (searchResults) searchResults.innerHTML = "";
          if (searchHint) searchHint.textContent = "Patient selected. Review details below and click Continue.";
        });
        searchResults.appendChild(item);
      });
    }

function selectExistingPatient(p) {
      selectedPatient = p;
      if (nameInput) nameInput.value = p.name || "";
      if (ageInput) ageInput.value = p.age || "";
      if (genderInput) genderInput.value = p.gender || "";
      if (phoneInput) phoneInput.value = p.phone || "";

      if (selectedBanner) selectedBanner.classList.remove("hidden");
      if (selectedNameEl) selectedNameEl.textContent = p.name || "—";
      if (selectedMetaEl) selectedMetaEl.textContent = `${p.patient_id || ""} · ${p.age || "—"} · ${p.gender || "—"} · 📞 ${p.phone || "—"}`;
      updateContinueState();
    }

    async function runPatientSearch() {
      const q = (searchInput ? searchInput.value : "").trim();
      if (q.length < 2) {
        if (searchResults) searchResults.innerHTML = "";
        if (searchHint) searchHint.textContent = "Type at least 2 characters to search. Or add a new patient below.";
        return;
      }

      try {
        const res = await safeFetchJson(`${API_BASE}/api/patients?q=${encodeURIComponent(q)}`, { method: "GET" });
        const data = res.data;
        const patients = Array.isArray(data) ? data : [];
        renderSearchResults(patients);
      } catch (err) {
        console.error("[New Consultation] Search failed:", err);
        if (searchHint) searchHint.textContent = "Could not reach the backend. Is the server running?";
      }
    }

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(runPatientSearch, 300);
      });
    }

if (clearSelectionBtn) {
      clearSelectionBtn.addEventListener("click", () => {
        selectedPatient = null;
        if (nameInput) nameInput.value = "";
        if (ageInput) ageInput.value = "";
        if (genderInput) genderInput.value = "";
        if (phoneInput) phoneInput.value = "";
        if (selectedBanner) selectedBanner.classList.add("hidden");
        if (selectedNameEl) selectedNameEl.textContent = "—";
        if (selectedMetaEl) selectedMetaEl.textContent = "—";
        if (searchHint) searchHint.textContent = "Type at least 2 characters to search by Patient Name, Patient ID, or Phone Number. Or add a new patient below.";
        updateContinueState();
      });
    }

    // Enable/disable Continue based on new-patient field completion.
    [nameInput, ageInput, genderInput, phoneInput].forEach(inp => {
      if (!inp) return;
      inp.addEventListener("input", () => {
        // If the user starts editing fields after selecting a patient, treat as a new/edit patient.
        selectedPatient = null;
        if (selectedBanner) selectedBanner.classList.add("hidden");
        updateContinueState();
      });
      inp.addEventListener("change", updateContinueState);
    });

    // ── Continue button ─────────────────────────────────────────────────
    if (continueBtn) {
      continueBtn.addEventListener("click", async () => {
        const name = (nameInput ? nameInput.value : "").trim();
        const age = (ageInput ? ageInput.value : "").trim();
        const gender = (genderInput ? genderInput.value : "").trim();
        const phone = (phoneInput ? phoneInput.value : "").trim();

        // Validate
        if (!name) { showToast("❌ Please enter the patient name."); nameInput && nameInput.focus(); return; }
        if (!age) { showToast("❌ Please enter the patient age."); ageInput && ageInput.focus(); return; }
        if (!gender) { showToast("❌ Please select the patient gender."); genderInput && genderInput.focus(); return; }

        let patient = selectedPatient;

        // If a new patient (not selected from search), create on backend (dedupe by phone).
        if (!patient) {
          try {
            const res = await safeFetchJson(`${API_BASE}/api/patients`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name, age, gender, phone }),
            });
            const data = res.data;
            if (!res.ok || !data || !data.patient) {
              const errMsg = res.error || (data && data.error ? data.error : "Failed to create patient.");
              showToast(`❌ ${errMsg}`, 5000);
              return;
            }
            patient = data.patient;
            if (data.created) {
              showToast("✅ Patient created successfully.");
            } else {
              showToast("ℹ️ Existing patient reused.");
            }
          } catch (err) {
            console.error("[New Consultation] Create patient failed:", err);
            showToast("❌ Could not reach backend. Is the server running?", 5000);
            return;
          }
        }

// Pre-fill the Dashboard patient fields.
        const patientIdEl = document.getElementById("field-patient-id");
        const patientPhoneEl = document.getElementById("field-patient-phone");
        if (patientIdEl) patientIdEl.value = (patient && patient.patient_id) || "";
        if (patientPhoneEl) patientPhoneEl.value = (patient && patient.phone) || phone || "";
        fieldName.value = name || (patient && patient.name) || "";
        fieldAge.value = age || (patient && patient.age) || "";
        fieldGender.value = gender || (patient && patient.gender) || "";

        // Reset the dashboard timeline/recording state so the workflow is fresh.
        try { resetDashboard(); } catch (e) {}

        // Re-apply the pre-filled demographic fields after reset.
        if (patientIdEl) patientIdEl.value = (patient && patient.patient_id) || "";
        if (patientPhoneEl) patientPhoneEl.value = (patient && patient.phone) || phone || "";
        fieldName.value = name || (patient && patient.name) || "";
        fieldAge.value = age || (patient && patient.age) || "";
        fieldGender.value = gender || (patient && patient.gender) || "";

        // Update the read-only patient display cards on the Dashboard.
        updatePatientDisplayFields();

        // Store the selected patient as the current patient for this consultation.
        currentPatient = patient || null;

        // Navigate to the Dashboard.
        if (typeof window.__showView === "function") {
          window.__showView("dashboard-view");
        } else {
          // Fallback: manually toggle classes.
          document.querySelectorAll(".views-container").forEach(v => v.classList.add("hidden"));
          const dash = document.getElementById("dashboard-view");
          if (dash) dash.classList.remove("hidden");
          document.querySelectorAll(".nav-item").forEach(b => {
            b.classList.toggle("active", b.getAttribute("data-view") === "dashboard-view");
          });
        }

        showToast("Patient selected. Ready to record the consultation.");
      });
    }

// Reset the page whenever the New Consultation view is opened.
    const ncNav = document.querySelector('.nav-item[data-view="new-consultation-view"]');
    if (ncNav) {
      ncNav.addEventListener("click", resetNewConsultation);
    }

// Set initial Continue state (disabled until patient selected or fields complete).
    updateContinueState();

    // ── Patients module integration hook ─────────────────────────────────
    // Expose a way for the Patients page to auto-select an existing patient
    // and open the New Consultation view without duplicating logic.
    window.__prefillNewConsultation = function (patient) {
      if (!patient) return;
      // Set the search input to the patient name so the UI reflects it.
      if (searchInput) searchInput.value = patient.name || patient.patient_id || "";
      // Reuse the existing selection logic (fills form + banner + enables Continue).
      selectExistingPatient(patient);
      // Keep the search results cleared and show a hint.
      if (searchResults) searchResults.innerHTML = "";
      if (searchHint) {
        searchHint.textContent = "Patient selected. Review details below and click Continue.";
      }
// Navigate to the New Consultation view.
      if (typeof window.__showView === "function") {
        window.__showView("new-consultation-view");
      }
    };
  })();

  // ══════════════════════════════════════════════════════════════════════
  // PATIENTS MODULE (Patient Management page)
  // Manages patient records only. Does NOT duplicate consultation cards.
  // ══════════════════════════════════════════════════════════════════════
  (function initPatientsModule() {
    const tbody        = document.getElementById("patients-tbody");
    const searchInput  = document.getElementById("patients-search");
    const countEl      = document.getElementById("patients-count");
    const loadingEl    = document.getElementById("patients-loading");
    const emptyEl      = document.getElementById("patients-empty");
    const paginationEl = document.getElementById("patients-pagination");
    const pageInfoEl   = document.getElementById("patients-page-info");
    const prevBtn      = document.getElementById("patients-prev");
    const nextBtn      = document.getElementById("patients-next");

    const formModal     = document.getElementById("patient-form-modal");
    const viewModal     = document.getElementById("patient-view-modal");
    const formError     = document.getElementById("patient-form-error");
    const formPatientId = document.getElementById("pf-patient-id");

    const PAGE_SIZE = 12;

    let allPatients = [];       // full dataset from backend
    let currentPage = 1;

    // ── Fetch all patients ──────────────────────────────────────────────
    async function fetchPatients() {
      if (loadingEl) loadingEl.classList.remove("hidden");
      try {
        const res = await safeFetchJson(`${API_BASE}/api/patients`, { method: "GET" });
        const data = res.data;
        allPatients = Array.isArray(data) ? data : [];
      } catch (e) {
        console.error("[Patients] Fetch failed:", e);
        allPatients = [];
        showToast("❌ Could not load patients. Is the server running?", 5000);
      } finally {
        if (loadingEl) loadingEl.classList.add("hidden");
        currentPage = 1;
        renderPatients();
      }
    }

// ── Filtering (real-time client-side by ID / Name / Phone) ──────────
    // EMR-style search logic that mirrors the backend search_patients().
    // Ranking (lowest number = highest priority):
    //   1. Exact Patient ID
    //   2. Prefix Patient ID
    //   3. Exact Phone Number
    //   4. Last 4/5 digits Phone Number
    //   5. Exact Patient Name
    //   6. Starts-with Patient Name
    //   7. Contains Patient Name
    function normalizePhone(value) {
      return String(value == null ? "" : value).replace(/\D/g, "");
    }

    function getFilteredPatients() {
      const q = (searchInput ? searchInput.value : "").trim();
      if (!q) return allPatients;

      const qLower = q.toLowerCase();
      const digits = normalizePhone(q);
      const digitsLen = digits.length;

      // Phone input rules:
      // - 10 digits -> exact full phone match
      // - 4 or 5 digits -> match stored number's last 4/5 digits
      // - otherwise (1-3 or 6-9 digits) -> no phone matching at all
      const phoneExact = digitsLen === 10 ? digits : null;
      const phoneTail  = (digitsLen === 4 || digitsLen === 5) ? digits : null;

      const ranked = [];
      allPatients.forEach(p => {
        const id    = String(p.patient_id || "").toLowerCase();
        const name  = String(p.name || "").toLowerCase();
        const phone = normalizePhone(p.phone);

        let rank = null;

        // 1. Exact Patient ID
        if (id === qLower) rank = 1;
        // 2. Prefix Patient ID
        else if (id.startsWith(qLower)) rank = 2;
        // 3. Exact Phone Number (10-digit input)
        else if (phoneExact !== null && phone === phoneExact) rank = 3;
        // 4. Last 4/5 digits Phone Number (4/5-digit input)
        else if (phoneTail !== null && phone.endsWith(phoneTail)) rank = 4;
        // 5. Exact Patient Name
        else if (name === qLower) rank = 5;
        // 6. Starts-with Patient Name
        else if (name.startsWith(qLower)) rank = 6;
        // 7. Contains Patient Name
        else if (qLower && name.includes(qLower)) rank = 7;

        if (rank !== null) ranked.push({ rank, name, p });
      });

      ranked.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
      return ranked.map(r => r.p);
    }

    // ── Helpers ─────────────────────────────────────────────────────────
    function formatDate(value) {
      if (!value) return "—";
      const d = new Date(value);
      if (isNaN(d.getTime())) return value;
      return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    }

function escapeHtmlSafe(str) {
      return String(str == null ? "" : str)
        .replace(/&/g, "&" + "amp;").replace(/</g, "&" + "lt;").replace(/>/g, "&" + "gt;")
        .replace(/\x22/g, "&" + "quot;").replace(/'/g, "&#39;");
    }

    // ── Render table with pagination ────────────────────────────────────
    function renderPatients() {
      const filtered = getFilteredPatients();
      const total = filtered.length;

      if (countEl) countEl.textContent = `${total} patient${total !== 1 ? "s" : ""}`;

      if (!total) {
        if (tbody) tbody.innerHTML = "";
        if (emptyEl) emptyEl.classList.remove("hidden");
        if (paginationEl) paginationEl.classList.add("hidden");
        return;
      }
      if (emptyEl) emptyEl.classList.add("hidden");

      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      if (currentPage > totalPages) currentPage = totalPages;

      const start = (currentPage - 1) * PAGE_SIZE;
      const pageItems = filtered.slice(start, start + PAGE_SIZE);

      if (tbody) {
        tbody.innerHTML = "";
        pageItems.forEach(p => {
          const tr = document.createElement("tr");
          tr.className = "patients-row";
          tr.innerHTML = `
            <td class="patients-id">${escapeHtmlSafe(p.patient_id)}</td>
            <td class="patients-name">${escapeHtmlSafe(p.name || "—")}</td>
            <td>${escapeHtmlSafe(p.age || "—")}</td>
            <td>${escapeHtmlSafe(p.gender || "—")}</td>
            <td>${escapeHtmlSafe(p.phone || "—")}</td>
            <td><span class="patients-count-pill">${p.total_consultations || 0}</span></td>
            <td>${p.last_visit ? formatDate(p.last_visit) : "Never"}</td>
            <td class="actions-col">
              <div class="patients-row-actions">
                <button type="button" class="btn btn-outline-small action-view" data-id="${escapeHtmlSafe(p.patient_id)}">View</button>
                <button type="button" class="btn btn-outline-small action-edit" data-id="${escapeHtmlSafe(p.patient_id)}">Edit</button>
                <button type="button" class="btn btn-outline-small action-delete" data-id="${escapeHtmlSafe(p.patient_id)}">Delete</button>
              </div>
            </td>
          `;
          tr.querySelector(".action-view").addEventListener("click", () => openViewModal(p));
          tr.querySelector(".action-edit").addEventListener("click", () => openFormModal(p));
          tr.querySelector(".action-delete").addEventListener("click", () => onDelete(p));
          tbody.appendChild(tr);
        });
      }

      // Pagination controls
      if (paginationEl) paginationEl.classList.remove("hidden");
      if (prevBtn) prevBtn.disabled = currentPage <= 1;
      if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
      if (pageInfoEl) {
        pageInfoEl.textContent = `Page ${currentPage} of ${totalPages} · ${total} total`;
      }
    }

    // ── Add / Edit modal ────────────────────────────────────────────────
    function openFormModal(patient) {
      const title = document.getElementById("patient-form-title");
      const nameEl = document.getElementById("pf-name");
      const ageEl = document.getElementById("pf-age");
      const genderEl = document.getElementById("pf-gender");
      const phoneEl = document.getElementById("pf-phone");

      if (formPatientId) formPatientId.value = patient ? patient.patient_id : "";
      if (title) title.textContent = patient ? "Edit Patient" : "Add Patient";
      if (nameEl) nameEl.value = patient ? patient.name : "";
      if (ageEl) ageEl.value = patient ? patient.age : "";
      if (genderEl) genderEl.value = patient ? patient.gender : "";
      if (phoneEl) phoneEl.value = patient ? patient.phone : "";
      if (formError) { formError.classList.add("hidden"); formError.textContent = ""; }

      if (formModal) {
        formModal.classList.remove("hidden");
        formModal.setAttribute("aria-hidden", "false");
      }
    }

    function closeFormModal() {
      if (formModal) {
        formModal.classList.add("hidden");
        formModal.setAttribute("aria-hidden", "true");
      }
    }

    function validateForm() {
      const nameEl = document.getElementById("pf-name");
      const ageEl = document.getElementById("pf-age");
      const genderEl = document.getElementById("pf-gender");
      const phoneEl = document.getElementById("pf-phone");
      const name = (nameEl ? nameEl.value : "").trim();
      const age = (ageEl ? ageEl.value : "").trim();
      const gender = genderEl ? genderEl.value : "";
      const phone = (phoneEl ? phoneEl.value : "").trim();

      if (!name) return "Patient name is required.";
      if (!age) return "Age is required.";
      if (isNaN(Number(age)) || Number(age) < 0 || Number(age) > 120) return "Age must be a valid number between 0 and 120.";
      if (!gender) return "Please select a gender.";
      if (!/^\d{10}$/.test(phone)) return "Phone number must be exactly 10 digits.";
      return null;
    }

    async function onSaveForm() {
      const err = validateForm();
      if (err) {
        if (formError) { formError.textContent = err; formError.classList.remove("hidden"); }
        return;
      }

      const name = document.getElementById("pf-name").value.trim();
      const age = document.getElementById("pf-age").value.trim();
      const gender = document.getElementById("pf-gender").value;
      const phone = document.getElementById("pf-phone").value.trim();
      const editingId = formPatientId ? formPatientId.value : "";

      const payload = { name, age, gender, phone };

      try {
        if (editingId) {
          const res = await safeFetchJson(`${API_BASE}/api/patients/${encodeURIComponent(editingId)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const data = res.data || {};
          if (!res.ok || !data.success) {
            showToast(`❌ ${res.error || data.error || "Failed to update patient."}`, 5000);
            return;
          }
          showToast("✅ Patient updated successfully.");
        } else {
          const res = await safeFetchJson(`${API_BASE}/api/patients`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const data = res.data || {};
          if (!res.ok || !data.success) {
            showToast(`❌ ${res.error || data.error || "Failed to add patient."}`, 5000);
            return;
          }
          showToast(data.created ? "✅ Patient added successfully." : "ℹ️ Existing patient reused.");
        }
        closeFormModal();
        fetchPatients();
      } catch (e) {
        console.error("[Patients] Save failed:", e);
        showToast("❌ Could not reach the backend.", 5000);
      }
    }

    // ── Delete ──────────────────────────────────────────────────────────
    async function onDelete(p) {
      const settings = loadSettings();
      const ns = settings.notifications || defaultSettings.notifications;
      const confirmBeforeDelete = ns && ns.confirmBeforeDelete !== undefined ? !!ns.confirmBeforeDelete : true;

      const ok = confirmBeforeDelete
        ? window.confirm(`Delete patient ${p.patient_id}?\n\nName: ${p.name || "—"}`)
        : true;
      if (!ok) return;

      try {
        const res = await safeFetchJson(`${API_BASE}/api/patients/${encodeURIComponent(p.patient_id)}`, { method: "DELETE" });
        const data = res.data || {};
        if (!res.ok) {
          showToast(`❌ ${res.error || data.error || "Failed to delete patient."}`, 5000);
          return;
        }
        showToast("🗑 Patient deleted successfully.");
        fetchPatients();
      } catch (e) {
        console.error("[Patients] Delete failed:", e);
        showToast("❌ Could not reach the backend.", 5000);
      }
    }

    // ── View modal ──────────────────────────────────────────────────────
    function setText(id, v) {
      const el = document.getElementById(id);
      if (el) el.textContent = v || "—";
    }

    function openViewModal(p) {
      setText("pv-patient-id", p.patient_id);
      setText("pv-patient-name", p.name);
      setText("pv-age", p.age);
      setText("pv-gender", p.gender);
      setText("pv-phone", p.phone);
      setText("pv-registered", formatDate(p.created_at));
      setText("pv-total", p.total_consultations || 0);
      setText("pv-last-visit", p.last_visit ? formatDate(p.last_visit) : "Never");
      setText("pv-name", p.name);
      setText("pv-id", p.patient_id);

      if (viewModal) {
        viewModal.classList.remove("hidden");
        viewModal.setAttribute("aria-hidden", "false");
      }
    }

    function closeViewModal() {
      if (viewModal) {
        viewModal.classList.add("hidden");
        viewModal.setAttribute("aria-hidden", "true");
      }
    }

    // ── Integration: View Consultation History ─────────────────────────
    function openPatientHistory(p) {
      closeViewModal();
      // Navigate to the existing Consultation History view.
      if (typeof window.__showView === "function") {
        window.__showView("consultation-history-view");
      }
      // Auto-filter the existing history by patient name.
      const historySearch = document.getElementById("history-search");
      if (historySearch) {
        historySearch.value = p.name || "";
        historySearch.dispatchEvent(new Event("input"));
      }
      // Refresh history render if available.
      if (typeof renderConsultationHistory === "function") {
        renderConsultationHistory();
      }
      showToast(`Showing consultation history for ${p.name || "patient"}.`);
    }

    // ── Integration: Start New Consultation ────────────────────────────
    function startNewConsultation(p) {
      closeViewModal();
      // Use the hook exposed by the New Consultation module to auto-select patient.
      if (typeof window.__prefillNewConsultation === "function") {
        window.__prefillNewConsultation(p);
      } else {
        // Fallback: just navigate.
        if (typeof window.__showView === "function") {
          window.__showView("new-consultation-view");
        }
      }
      showToast(`Patient ${p.name || ""} selected. Ready to record consultation.`);
    }

    // ── Wire up UI events ──────────────────────────────────────────────
    const addBtn = document.getElementById("patients-add-btn");
    if (addBtn) addBtn.addEventListener("click", () => openFormModal(null));

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        currentPage = 1;
        renderPatients();
      });
    }

    if (prevBtn) prevBtn.addEventListener("click", () => { if (currentPage > 1) { currentPage--; renderPatients(); } });
    if (nextBtn) nextBtn.addEventListener("click", () => { currentPage++; renderPatients(); });

    const saveBtn = document.getElementById("pf-save");
    if (saveBtn) saveBtn.addEventListener("click", onSaveForm);

    // Modal close handlers
    document.querySelectorAll("[data-action='close-patient-modal']").forEach(b => {
      b.addEventListener("click", closeFormModal);
    });
    document.querySelectorAll("[data-action='close-patient-view']").forEach(b => {
      b.addEventListener("click", closeViewModal);
    });

    const viewHistoryBtn = document.getElementById("pv-view-history");
    if (viewHistoryBtn) {
      viewHistoryBtn.addEventListener("click", () => {
        const id = document.getElementById("pv-patient-id").textContent;
        const patient = allPatients.find(p => p.patient_id === id);
        if (patient) openPatientHistory(patient);
      });
    }

    const startConsultBtn = document.getElementById("pv-start-consultation");
    if (startConsultBtn) {
      startConsultBtn.addEventListener("click", () => {
        const id = document.getElementById("pv-patient-id").textContent;
        const patient = allPatients.find(p => p.patient_id === id);
        if (patient) startNewConsultation(patient);
      });
    }

    // ESC key closes modals
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeFormModal(); closeViewModal(); }
    });

    // Load patients when the Patients view is opened.
    const patientsNav = document.querySelector('.nav-item[data-view="patients-view"]');
    if (patientsNav) {
      patientsNav.addEventListener("click", () => {
        fetchPatients();
      });
    }

    // Initial load (only if the view is present).
    if (document.getElementById("patients-tbody")) {
      fetchPatients();
    }
  })();
});
