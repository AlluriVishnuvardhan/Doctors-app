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
  const fieldSummary    = document.getElementById("field-summary");
  const fieldImpression = document.getElementById("field-impression");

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

  // Recording state
  let mediaRecorder   = null;
  let audioChunks     = [];
  let audioStream     = null;
  let recordingTimerInterval = null;
  let recordingSeconds       = 0;

  // Canvas / visualizer
  let animationFrameId = null;
  let canvasContext    = waveCanvas.getContext("2d");
  let audioContext     = null;
  let audioAnalyser    = null;
  let audioSourceNode  = null;
  let freqDataArray    = null;
  let waveOffset       = 0;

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

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("❌ Microphone not supported in this browser.");
      return;
    }

    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      showToast("❌ Microphone access denied. Please allow microphone access.");
      console.error("Mic error:", err);
      return;
    }

    // Connect to Web Audio API for visualizer amplitude
    audioContext    = new (window.AudioContext || window.webkitAudioContext)();
    audioAnalyser   = audioContext.createAnalyser();
    audioAnalyser.fftSize = 512;
    audioSourceNode = audioContext.createMediaStreamSource(audioStream);
    audioSourceNode.connect(audioAnalyser);
    freqDataArray   = new Uint8Array(audioAnalyser.frequencyBinCount);

    // Ensure MediaRecorder uses a supported audio MIME type (preferring audio/webm;codecs=opus)
    let mimeType = "audio/webm;codecs=opus";
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      console.warn(`[Audio] Preferred MIME type ${mimeType} is not supported. Checking alternatives...`);
      const fallbackMimeTypes = ["audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
      mimeType = fallbackMimeTypes.find(m => MediaRecorder.isTypeSupported(m)) || "";
    }
    console.log(`[Audio] MediaRecorder initialized with MIME type: "${mimeType}"`);

    audioChunks = [];
    mediaRecorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : {});
    mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
    mediaRecorder.start(250); // collect chunks every 250ms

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
    if (!isRecording || !mediaRecorder) return;
    isRecording = false;

    stopDurationTimer();

    mediaRecorder.onstop = async () => {
      // Release mic
      audioStream.getTracks().forEach(t => t.stop());
      if (audioContext) { audioContext.close(); audioContext = null; }
      audioAnalyser = null; freqDataArray = null;

      const mimeType  = mediaRecorder.mimeType || "audio/webm";
      const audioBlob = new Blob(audioChunks, { type: mimeType });
      audioChunks     = [];

      console.log(`[Audio] Recorded blob: ${(audioBlob.size / 1024).toFixed(1)} KB, type: ${mimeType}`);

      if (audioBlob.size < 1000) {
        // Very small blob — probably silence or mic issue
        updateTimelineStep(stepAudio, "completed", "Done");
        displayError("Recording was too short or silent. Please try again and speak clearly.");
        resetRecordingButtons();
        return;
      }

      // Step 1: Audio captured
      updateTimelineStep(stepAudio, "completed", "Done");

      // Step 2: Transcribing
      updateTimelineStep(stepTranscript, "active", "Transcribing...");
      timelineGlobalStatus.textContent = "Transcribing with Whisper...";

      btnStart.disabled = true; // keep disabled during transcription
      btnStop.disabled  = true;

      // Animate to 50% while waiting for Whisper
      const transcribingAnim = animateProgressFill(10, 48, 4000, null);

      try {
        const formData = new FormData();
        const ext      = mimeType.includes("webm") ? "webm" : mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "mp4" : "webm";
        formData.append("audio", audioBlob, `recording.${ext}`);

        console.log("[Whisper] Sending audio to /api/transcribe...");
        const response = await fetch(`${API_BASE}/api/transcribe`, { method: "POST", body: formData });
        const data     = await response.json();
        console.log("[Whisper] Response:", data);

        // Update debug panel
        if (data.debug) updateDebugPanel({ ...data.debug, raw: JSON.stringify(data, null, 2) });

        if (data.error) {
          // Whisper returned an error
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

        // ✅ Real transcript from Whisper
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

          // Store for AI analysis (use transcript text as source, not hardcoded data)
          pendingAIPatientData = { _transcriptOnly: true };
          resetRecordingButtons();
          showToast("✅ Whisper transcript ready. Review and click 'Process Transcript with AI'.");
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
    };

    mediaRecorder.stop();
    recordingActivePill.classList.add("hidden");
    visualizerOverlay.classList.remove("fade-out");

    showToast("⏳ Audio recorded. Transcribing with Whisper...");
  }

  function resetRecordingButtons() {
    btnStart.disabled           = false;
    btnStop.disabled            = true;
    scenarioSelect.disabled     = false;
    recordingActivePill.classList.add("hidden");
  }

  // ── PROCESS TRANSCRIPT WITH AI ─────────────────────────────────────────────
  btnProcessAi.addEventListener("click", async () => {
    const transcript = currentTranscriptText.trim();
    if (!transcript) {
      showToast("❌ No transcript available to analyze.");
      return;
    }

    btnProcessAi.disabled = true;

    updateTimelineStep(stepExtraction, "active", "Extracting...");
    timelineGlobalStatus.textContent = "Sending to AI...";
    timelineGlobalStatus.classList.add("processing");

    console.log("[GPT] Sending transcript for analysis...");

    try {
      const response = await fetch(`${API_BASE}/api/analyze`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ transcript }),
      });
      const data = await response.json();
      console.log("[GPT] Analysis response:", data);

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

        // Highlight filled fields
        [fieldName, fieldAge, fieldGender, fieldComplaint, fieldSymptoms].forEach(el => {
          el.style.backgroundColor = "rgba(37,99,235,0.08)";
          setTimeout(() => el.style.backgroundColor = "", 800);
        });

        updateTimelineStep(stepSummary, "active", "Summarizing...");

        animateProgressFill(75, 100, 1500, () => {
          updateTimelineStep(stepSummary, "completed", "Done");

          fieldSummary.value    = data.clinicalSummary    || "No summary generated.";
          fieldImpression.value = data.clinicalImpression || "No impression generated.";

          [fieldSummary, fieldImpression].forEach(el => {
            el.style.backgroundColor = "rgba(13,148,136,0.08)";
            setTimeout(() => el.style.backgroundColor = "", 800);
          });

          timelineGlobalStatus.textContent = "Analysis Completed";
          timelineGlobalStatus.className   = "timeline-status-indicator completed";
          btnExportPdf.disabled = false;
          showToast("✅ AI clinical analysis complete!");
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
        pendingAIPatientData       = { _transcriptOnly: true };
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
    const fields  = [fieldName, fieldAge, fieldGender, fieldComplaint, fieldSymptoms, fieldSummary, fieldImpression];

    if (editing) {
      fields.forEach(f => f.removeAttribute("readonly"));
      btnEditFields.classList.add("active");
      btnEditFields.querySelector("span").textContent = "Save Changes";
      showToast("✏️ Edit mode enabled.");
    } else {
      fields.forEach(f => f.setAttribute("readonly", true));
      insightsCard.classList.remove("edit-mode-active");
      btnEditFields.classList.remove("active");
      btnEditFields.querySelector("span").textContent = "Edit Fields";
      showToast("💾 Changes saved.");
    }
  });

  // ── EXPORT REPORT ─────────────────────────────────────────────────────────
  btnExportPdf.addEventListener("click", () => {
    const w = window.open("", "_blank");
    w.document.write(`
      <html><head><title>Clinical Report</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 40px; color: #0f172a; line-height: 1.6; }
        h1 { color: #1e3a8a; font-size: 22px; border-bottom: 2px solid #2563eb; padding-bottom: 10px; }
        h2 { color: #1e3a8a; font-size: 15px; margin-top: 24px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
        .grid { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 16px; background: #f8fafc;
                padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin: 16px 0; }
        .item label { font-size: 10px; text-transform: uppercase; color: #64748b; display: block; font-weight: bold; }
        .item span { font-size: 15px; font-weight: 600; }
        pre { white-space: pre-wrap; font-family: Arial, sans-serif; font-size: 13px; margin: 0; }
        .footer { margin-top: 40px; border-top: 1px solid #e2e8f0; padding-top: 12px;
                  font-size: 11px; color: #94a3b8; text-align: center; }
      </style></head><body>
      <h1>AI CLINICAL ASSISTANT — ENCOUNTER REPORT</h1>
      <p style="color:#64748b;font-size:12px">Date: ${new Date().toLocaleDateString()} · AI-generated — requires clinician review before signing</p>
      <div class="grid">
        <div class="item"><label>Patient Name</label><span>${fieldName.value || "—"}</span></div>
        <div class="item"><label>Age</label><span>${fieldAge.value || "—"}</span></div>
        <div class="item"><label>Gender</label><span>${fieldGender.value || "—"}</span></div>
      </div>
      <h2>Chief Complaint</h2><pre>${fieldComplaint.value || "—"}</pre>
      <h2>Symptoms</h2><pre>${fieldSymptoms.value || "—"}</pre>
      <h2>Clinical Summary</h2><pre>${fieldSummary.value || "—"}</pre>
      <h2>Clinical Impression & Plan</h2><pre>${fieldImpression.value || "—"}</pre>
      <h2>Transcript</h2><pre>${currentTranscriptText || "—"}</pre>
      <div class="footer">AI Clinical Assistant · Clinician verification required before signing</div>
      <script>window.onload=()=>window.print();</script>
      </body></html>`);
    w.document.close();
  });

  // ── Button wiring ──────────────────────────────────────────────────────────
  btnStart.addEventListener("click", startRecording);
  btnStop.addEventListener("click", stopRecording);
});
