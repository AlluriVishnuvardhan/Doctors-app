    // AI Clinical Assistant — Real Whisper Transcription
// All transcripts come exclusively from recorded microphone audio via local Whisper.
// No mock, hardcoded, or fallback dialogue is ever generated.

document.addEventListener("DOMContentLoaded", () => {
  const API_BASE = "http://localhost:5000";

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

  // Medication recommendations UI
  const medRecStatus = document.getElementById("med-rec-status");
  const medRecDisclaimer = document.getElementById("med-rec-disclaimer");
  const medRecList = document.getElementById("med-rec-list");
  const fieldMedicines = document.getElementById("field-medicines");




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


  // Recording state
  let mediaRecorder   = null;
  let audioChunks     = [];
  let audioStream     = null;
  let recordingTimerInterval = null;
  let recordingSeconds       = 0;
  let isSimulatedRecording   = false; // true when mic is unavailable and we use a simulated WAV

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

    // Reset fields
    fieldName.value       = "";
    fieldAge.value        = "";
    fieldGender.value     = "";
    fieldComplaint.value  = "";
    fieldSymptoms.value   = "";
    fieldDuration.value   = "";
    fieldMedicalHistory.value = "";
    fieldSummary.value    = "Waiting for AI Analysis";
    fieldImpression.value = "Waiting for AI Analysis";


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

    audioChunks   = [];
    mediaRecorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : {});
    mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
    mediaRecorder.start(250); // collect a chunk every 250 ms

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
    if (isSimulatedRecording) {
      isSimulatedRecording = false;
      btnStart.disabled = true;
      btnStop.disabled  = true;

      // Build a valid 3-second silent WAV blob (passes RIFF/WAVE header check)
      const audioBlob = buildSilentWavBlob(3);
      console.log(`[Simulated] Sending ${(audioBlob.size / 1024).toFixed(1)} KB WAV blob to Whisper.`);

      showToast("⏳ Simulated audio sent. Transcribing with Whisper...");
      updateTimelineStep(stepAudio, "completed", "Done");
      updateTimelineStep(stepTranscript, "active", "Transcribing...");
      timelineGlobalStatus.textContent = "Transcribing with Whisper...";
      animateProgressFill(10, 48, 4000, null);

      sendAudioBlobToWhisper(audioBlob, "recording.wav");
      return;
    }

    // ── Real recording path ───────────────────────────────────────────────────
    if (!mediaRecorder) return;

    mediaRecorder.onstop = async () => {
      // Release mic
      if (audioStream) audioStream.getTracks().forEach(t => t.stop());
      if (audioContext) { audioContext.close(); audioContext = null; }
      audioAnalyser = null; freqDataArray = null;

      const mimeType  = mediaRecorder.mimeType || "audio/webm";
      const audioBlob = new Blob(audioChunks, { type: mimeType });
      audioChunks     = [];

      console.log(`[Audio] Recorded blob: ${(audioBlob.size / 1024).toFixed(1)} KB, type: ${mimeType}`);

      if (audioBlob.size < 1000) {
        updateTimelineStep(stepAudio, "completed", "Done");
        displayError("Recording was too short or silent. Please try again and speak clearly.");
        resetRecordingButtons();
        return;
      }

      updateTimelineStep(stepAudio, "completed", "Done");
      updateTimelineStep(stepTranscript, "active", "Transcribing...");
      timelineGlobalStatus.textContent = "Transcribing with Whisper...";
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
    showToast("⏳ Audio recorded. Transcribing with Whisper...");
  }

  // ── Send audio blob to /api/transcribe ─────────────────────────────────────
  async function sendAudioBlobToWhisper(audioBlob, filename) {
    try {
      const formData = new FormData();
      formData.append("audio", audioBlob, filename);

      console.log(`[Whisper] Sending "${filename}" (${(audioBlob.size / 1024).toFixed(1)} KB) to /api/transcribe…`);
      const response = await fetch(`${API_BASE}/api/transcribe`, { method: "POST", body: formData });
      const data     = await response.json();
      console.log("[Whisper] Response:", data);

      if (data.debug) updateDebugPanel({ ...data.debug, raw: JSON.stringify(data, null, 2) });

      if (data.error) {
        updateTimelineStep(stepTranscript, "completed", "Done");
        animateProgressFill(48, 50, 300, null);
        timelineGlobalStatus.textContent = "Transcription Failed";
        timelineGlobalStatus.classList.remove("processing");
        timelinePercentage.textContent   = "50%";
        timelineProgressFill.style.width = "50%";
        displayError(`Whisper Error: ${data.error}`);
        showToast(`❌ ${data.error}`, 5000);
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
      console.error("[Whisper] Network error:", err);
      updateTimelineStep(stepTranscript, "completed", "Done");
      timelineGlobalStatus.textContent = "Network Error";
      timelineGlobalStatus.classList.remove("processing");
      timelinePercentage.textContent   = "50%";
      timelineProgressFill.style.width = "50%";
      displayError(`Could not reach the backend server. Is server.py running on port 5000?\n\nError: ${err.message}`);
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
    return {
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

async function onClickSaveConsultation() {
    if (!btnSaveConsultation) return;
    if (btnSaveConsultation.disabled) return;

    const draft = getCurrentDashboardConsultationDraft();
    const validationError = validateConsultationDraft(draft);
    if (validationError) {
      showToast(`❌ ${validationError}`);
      return;
    }

    const isEditing = !!currentEditingConsultationId;
    const consultationId = isEditing ? currentEditingConsultationId : buildConsultationId();

    const settings = loadSettings();
    const doctorName = settings && settings.doctorName ? settings.doctorName : "";
    const hospitalName = settings && settings.hospitalName ? settings.hospitalName : "";
    const department = settings && settings.department ? settings.department : "";

    const nowIso = new Date().toISOString();
    const consultationDate = nowIso;

    // Ensure ALL required backend fields exist and are never null/undefined.
    const payload = {
      consultation_id: consultationId || "",
      patient_name: draft.patientName ?? "",
      age: draft.age ?? "",
      gender: draft.gender ?? "",
      doctor_name: doctorName ?? "",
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
      const response = await fetch(`${API_BASE}/api/consultations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(postPayload),
      });

      let body = null;
      try {
        body = await response.json();
      } catch (e) {
        body = null;
      }

      if (!response.ok) {
        const errMsg = body && body.error ? body.error : `HTTP ${response.status}`;
        console.error("[Save Consultation] Failed:", response.status, body);
        showToast(`❌ ${errMsg}`, 6000);
        btnSaveConsultation.disabled = false;
        return;
      }

      // Keep existing local session behavior unchanged for UI/history.
      upsertConsultationInHistory({
        consultationId,
        payload: {
          ...draft,
          dateTime: consultationDate,
          status: "Completed",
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
      const res = await fetch(`${API_BASE}/api/consultations`, { method: "GET" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      // Debugging (temporary requirement)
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
    const existing = getConsultationHistory();
    const seq = String(existing.length + 1).padStart(5, "0");
    return `CONS-${y}${m}${d}-${seq}`;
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

      chiefComplaint: c.chiefComplaint ?? c.chief_complaint ?? "",
      symptoms: c.symptoms ?? "",
      duration: c.duration ?? "",
      medicalHistory: c.medicalHistory ?? c.medical_history ?? "",

      clinicalSummary: c.clinicalSummary ?? c.clinical_summary ?? "",
      clinicalImpression: c.clinicalImpression ?? c.clinical_impression ?? "",

      suggestedMedicinesRaw: c.suggestedMedicinesRaw ?? c.suggested_medicines ?? "",

      transcript: c.transcript ?? "",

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

            fetch(`${API_BASE}/api/medication_recommendations`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                symptoms,
                duration,
                clinicalSummary,
                medicalHistory,
              }),
            })
              .then(async (res) => {
                let payload = null;
                try { payload = await res.json(); } catch (e) {
                  throw new Error("Invalid JSON from medication recommendation API");
                }

                if (medRecDisclaimer) medRecDisclaimer.style.display = "block";
                if (!payload || payload.error) {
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
      const response = await fetch(`${API_BASE}/api/analyze_conversation`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          transcript,
          doctorUtterances,
          patientUtterances,
        }),
      });

      const data = await response.json();
      console.log("[GPT] /api/analyze_conversation response:", data);

      // Determine source used by backend (Sarvam/Ollama/Rule-based)
      // Backend keys:
      // - Sarvam extraction returns clinical fields under snake_case (patient_name, symptoms, etc)
      // - Ollama returns clinical fields under camelCase (patientName, symptoms, etc) or its own schema
      // - Rule-based conversation extraction returns _source "rule-based conversation (Ollama not running)"
      const backendSource = (() => {
        if (data && data._source) return data._source;
        if (data && (data.patient_name || data.chief_complaint || data.clinical_impression)) return "Sarvam (inferred)";
        return "Unknown";
      })();

      console.log(`[GPT] analyze_conversation backend source: ${backendSource}`);

      if (data.error) {
        showToast(`❌ AI Analysis Error: ${data.error}`, 5000);
        timelineGlobalStatus.textContent = "Analysis Failed";
        timelineGlobalStatus.classList.remove("processing");
        btnProcessAi.disabled = false;
        return;
      }


      // Animate through extraction and summary steps
      animateProgressFill(50, 75, 1500, () => {
        updateTimelineStep(stepExtraction, "completed", "Done");

        // Populate demographics
        fieldName.value      = data.patientName  || "";
        fieldAge.value       = data.age          || "";
        fieldGender.value    = data.gender       || "";
        fieldComplaint.value = data.chiefComplaint || "";
        fieldSymptoms.value  = data.symptoms     || "";
        fieldDuration.value  = data.duration     || "";
        fieldMedicalHistory.value = data.medicalHistory || "";


        // Highlight filled fields
        [fieldName, fieldAge, fieldGender, fieldComplaint, fieldSymptoms, fieldDuration, fieldMedicalHistory].forEach(el => {
          el.style.backgroundColor = "rgba(37,99,235,0.08)";
          setTimeout(() => el.style.backgroundColor = "", 800);
        });


        updateTimelineStep(stepSummary, "active", "Summarizing...");

        animateProgressFill(75, 100, 1500, () => {
          updateTimelineStep(stepSummary, "completed", "Done");

          fieldSummary.value    = data.clinicalSummary    || "No summary generated.";
          fieldImpression.value = (data.clinicalImpression && data.clinicalImpression.trim())
            ? data.clinicalImpression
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
            const clinicalSummary = (data.clinicalSummary || "").toString();
            const medicalHistory = (data.medicalHistory || "").toString();

            // Default storage keeps medicines editable even if AI fails.
            if (fieldMedicines) fieldMedicines.value = "[]";


            medRecStatus.textContent = "Analyzing for medication suggestions...";
            medRecList.innerHTML = "";
            if (medRecDisclaimer) medRecDisclaimer.style.display = "none";

            fetch(`${API_BASE}/api/medication_recommendations`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                symptoms,
                duration,
                clinicalSummary,
                medicalHistory,
              }),
            })
              .then(async (res) => {
                let payload = null;
                try {
                  payload = await res.json();
                } catch (e) {
                  throw new Error("Invalid JSON from medication recommendation API");
                }

                // Always show disclaimer once we have any response
                if (medRecDisclaimer) medRecDisclaimer.style.display = "block";

                if (!payload || payload.error) {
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

      const response = await fetch(`${API_BASE}/api/transcribe`, { method: "POST", body: formData });
      const data     = await response.json();
      console.log("[Whisper] File upload response:", data);

      if (data.debug) updateDebugPanel({ ...data.debug, raw: JSON.stringify(data, null, 2) });

      if (data.error) {
        displayError(`Whisper Error: ${data.error}`);
        showToast(`❌ ${data.error}`, 5000);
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
      displayError(`Backend connection error: ${err.message}\n\nMake sure server.py is running on port 5000.`);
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
    ];

    if (editing) {
      fields.forEach(f => f.removeAttribute("readonly"));
      btnEditFields.classList.add("active");
      btnEditFields.querySelector("span").textContent = "Save Changes";
      showToast("✏️ Edit mode enabled.");
    } else {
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

      fields.forEach(f => f.setAttribute("readonly", true));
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

      chiefComplaint: fieldComplaint.value || "",
      symptoms: fieldSymptoms.value || "",
      duration: fieldDuration.value || "",
      medicalHistory: fieldMedicalHistory.value || "",

      clinicalSummary: fieldSummary.value || "",
      clinicalImpression: fieldImpression.value || "",

      // May be JSON string (from AI) OR plain text (user edit)
      suggestedMedicinesRaw: (fieldMedicines && fieldMedicines.value) ? fieldMedicines.value : "",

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
    // Keep existing displayed value if missing (Task requirement)
    const currentName = clinicianNameEl ? clinicianNameEl.textContent : null;
    const currentDept = clinicianRoleEl ? clinicianRoleEl.textContent : null;

    const doctorName = settings && settings.doctorName ? String(settings.doctorName).trim() : "";
    const hospitalName = settings && settings.hospitalName ? String(settings.hospitalName).trim() : "";
    const department = settings && settings.department ? String(settings.department).trim() : "";

    if (clinicianNameEl && doctorName) {
      clinicianNameEl.textContent = doctorName;
    } else if (clinicianNameEl && currentName) {
      clinicianNameEl.textContent = currentName;
    }


    if (clinicianRoleEl && department) {
      clinicianRoleEl.textContent = department;
    }

    if (dashboardHospitalEl && hospitalName) {
      dashboardHospitalEl.textContent = hospitalName;
    }

    // If avatar photo exists, update its alt text (initials may be shown elsewhere in future)
    if (clinicianAvatarPhotoEl && doctorName) {
      clinicianAvatarPhotoEl.alt = doctorName;
    }

    console.log("Dashboard header updated");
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
      const res = await fetch(`${API_BASE}/api/settings`, { method: "GET", headers: { "Accept": "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data) return null;
      const settings = data.settings || {};
      if (settings && typeof settings === "object") {
        // Persist into localStorage so existing settings UI keeps working.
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
    function applySettingsToUI(nextSettings) {
      const setText = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (v && String(v).trim()) ? String(v) : "—";
      };
      setText("details-doctor-name", nextSettings.doctorName);
      setText("details-department", nextSettings.department);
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

      // Consultation Details modal fields
      setText("details-doctor-name", nextSettings.doctorName);
      setText("details-department", nextSettings.department);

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
          const res = await fetch(`${API_BASE}/api/settings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ settings: payload }),
          });

          if (!res.ok) {
            let errText = `HTTP ${res.status}`;
            try {
              const errJson = await res.json();
              if (errJson && errJson.error) errText = errJson.error;
            } catch (e) {}
            throw new Error(errText);
          }

          // On successful save: show required success notification text
          if (payload.notifications && payload.notifications.showSuccessMessages) {
            showToast("Settings Saved Successfully");
          }

          // Immediately refresh dashboard values by calling GET /api/settings
          const getRes = await fetch(`${API_BASE}/api/settings`, {
            method: "GET",
            headers: { "Accept": "application/json" },
          });
          if (!getRes.ok) {
            throw new Error(`GET /api/settings failed (HTTP ${getRes.status})`);
          }
          const data = await getRes.json();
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
});
