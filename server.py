"""
AI Clinical Assistant — Flask Backend (100% Local, No API Key Required)
- Transcription : faster-whisper (runs locally, no internet needed)
- AI Analysis   : Ollama local LLM (if installed) with rule-based fallback
"""

import os
import re
import json
import logging
import datetime
import subprocess
import urllib.request
import urllib.error
from pathlib import Path

from flask import Flask, request, jsonify, send_from_directory, send_file
from flask_cors import CORS
from dotenv import load_dotenv

load_dotenv()

# ─── Config ───────────────────────────────────────────────────────────────────
PORT             = int(os.getenv("PORT", 5000))
WHISPER_MODEL    = os.getenv("WHISPER_MODEL", "base")   # tiny | base | small | medium | large
OLLAMA_URL       = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL     = os.getenv("OLLAMA_MODEL", "llama3")

BASE_DIR         = Path(__file__).parent
DEBUG_AUDIO_DIR  = BASE_DIR / "debug_audio"
DEBUG_AUDIO_DIR.mkdir(exist_ok=True)

# ─── Logging ──────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S"
)
log = logging.getLogger(__name__)

# ─── Load Whisper model (once at startup) ─────────────────────────────────────
log.info(f"Loading faster-whisper model: '{WHISPER_MODEL}'")
log.info("(First run will download the model — subsequent runs load from cache)")

try:
    from faster_whisper import WhisperModel
    # Use CPU with int8 quantization — works on any machine, no GPU needed
    whisper_model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    log.info(f"✅ Whisper model '{WHISPER_MODEL}' loaded successfully")
except Exception as e:
    log.error(f"❌ Failed to load Whisper model: {e}")
    whisper_model = None

# ─── Flask app ────────────────────────────────────────────────────────────────
app = Flask(__name__, static_folder=str(BASE_DIR), static_url_path="")
CORS(app)


# ─── Static file serving ──────────────────────────────────────────────────────
@app.route("/")
def index():
    return send_file(str(BASE_DIR / "index.html"))

@app.route("/<path:filename>")
def static_files(filename):
    return send_from_directory(str(BASE_DIR), filename)


# ─── /api/transcribe ──────────────────────────────────────────────────────────
@app.route("/api/transcribe", methods=["POST"])
def transcribe():
    """Receives audio blob, saves for debugging, converts to WAV using FFmpeg, transcribes with local Whisper."""
    if whisper_model is None:
        return jsonify({"error": "Whisper model failed to load. Check server startup logs."}), 500

    if "audio" not in request.files:
        return jsonify({"error": "No audio file provided in request."}), 400

    audio_file = request.files["audio"]
    audio_bytes = audio_file.read()

    if len(audio_bytes) < 500:
        return jsonify({"error": "Audio file is empty or too short. Please record for at least 1 second."}), 400

    # ── Verify browser-generated .webm file is valid ──────────────────────────
    content_type = audio_file.content_type or "audio/webm"
    ext = "webm"
    if "mp4" in content_type:  ext = "mp4"
    elif "ogg" in content_type: ext = "ogg"
    elif "wav" in content_type: ext = "wav"

    if ext == "webm":
        # EBML signature for WebM files is \x1a\x45\xdf\xa3
        if not audio_bytes.startswith(b'\x1a\x45\xdf\xa3'):
            log.error("Validation error: Uploaded webm audio file lacks valid EBML/WebM header signature.")
            return jsonify({"error": "Invalid audio data: browser-generated WebM recording is corrupted or invalid."}), 400

    # ── Save original audio ────────────────────────────────────────────────────
    timestamp    = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    debug_filename = f"recording_{timestamp}.{ext}"
    debug_path     = DEBUG_AUDIO_DIR / debug_filename

    with open(debug_path, "wb") as f:
        f.write(audio_bytes)

    # ── Convert .webm to .wav using FFmpeg ─────────────────────────────────────
    wav_filename = f"recording_{timestamp}.wav"
    wav_path     = DEBUG_AUDIO_DIR / wav_filename

    # Normalize to 16kHz mono WAV format (ideal for Whisper)
    cmd = [
        "ffmpeg", "-y",
        "-i", str(debug_path),
        "-ac", "1",
        "-ar", "16000",
        "-acodec", "pcm_s16le",
        str(wav_path)
    ]

    try:
        result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    except subprocess.CalledProcessError as e:
        error_msg = e.stderr.decode("utf-8", errors="ignore").strip()
        log.error(f"FFmpeg conversion failed: {error_msg}")
        return jsonify({
            "error": "Audio conversion failed: FFmpeg was unable to process the recorded audio.",
            "details": error_msg
        }), 500
    except FileNotFoundError:
        log.error("FFmpeg executable not found in system PATH.")
        return jsonify({
            "error": "Audio conversion failed: FFmpeg is not installed or not available in the system PATH."
        }), 500

    original_size = len(audio_bytes)
    converted_size = wav_path.stat().st_size

    # ── Log Conversion Metadata ────────────────────────────────────────────────
    log.info("━━━ AUDIO CONVERSION (FFMPEG) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    log.info(f"  Original File   : {debug_filename}")
    log.info(f"  Original Format : {content_type}")
    log.info(f"  Original Size   : {original_size} bytes ({original_size / 1024:.1f} KB)")
    log.info(f"  Converted Path  : {wav_path}")
    log.info(f"  Converted Size  : {converted_size} bytes ({converted_size / 1024:.1f} KB)")
    log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

    # ── Run local Whisper ──────────────────────────────────────────────────────
    try:
        segments, info = whisper_model.transcribe(
            str(wav_path),
            beam_size=5,
            language=None,          # auto-detect
            vad_filter=True,        # skip silence
            vad_parameters={"min_silence_duration_ms": 500},
        )

        transcript_parts = []
        for seg in segments:
          text = seg.text.strip()
          if text:
            transcript_parts.append(text)

        transcript_text = " ".join(transcript_parts).strip()
        duration        = round(info.duration, 1)
        language        = info.language

        log.info("━━━ WHISPER (LOCAL) RESPONSE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        log.info(f"  Language   : {language} (confidence: {info.language_probability:.2f})")
        log.info(f"  Duration   : {duration}s")
        log.info(f"  Transcript : {transcript_text!r}")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

        if not transcript_text:
            return jsonify({
                "error": (
                    "Whisper returned an empty transcript. "
                    "The audio may be silent, too noisy, or contain no speech. "
                    "Try speaking clearly and closer to the microphone."
                ),
                "debug": {
                    "file": wav_filename, "size_kb": round(converted_size / 1024, 1),
                    "duration": duration,   "language": language,
                }
            })

        return jsonify({
            "transcript": transcript_text,
            "debug": {
                "file":     wav_filename,
                "path":     str(wav_path),
                "size_kb":  round(converted_size / 1024, 1),
                "duration": duration,
                "language": language,
                "model":    WHISPER_MODEL,
            }
        })

    except Exception as e:
        log.error(f"Whisper transcription error: {e}")
        return jsonify({"error": f"Transcription failed: {str(e)}"}), 500


# ─── /api/analyze ─────────────────────────────────────────────────────────────
@app.route("/api/analyze", methods=["POST"])
def analyze():
    """
    Sends transcript to local Ollama LLM for clinical extraction.
    Falls back to rule-based extraction if Ollama is not running.
    """
    body = request.get_json()
    if not body or "transcript" not in body:
        return jsonify({"error": "No transcript provided"}), 400

    transcript = body["transcript"].strip()
    if not transcript:
        return jsonify({"error": "Transcript is empty"}), 400

    log.info("━━━ AI ANALYSIS REQUEST ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    log.info(f"  Length: {len(transcript)} chars")

    # ── Try Ollama first ───────────────────────────────────────────────────────
    ollama_result = try_ollama_analysis(transcript)
    if ollama_result:
        log.info(f"  Source : Ollama ({OLLAMA_MODEL})")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        return jsonify(ollama_result)

    # ── Rule-based fallback ────────────────────────────────────────────────────
    log.info("  Source : Rule-based extraction (Ollama not running)")
    log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    result = rule_based_extraction(transcript)
    return jsonify(result)


# ─── Ollama helper ────────────────────────────────────────────────────────────
def try_ollama_analysis(transcript: str) -> dict | None:
    """Calls local Ollama API. Returns None if Ollama is not available."""
    PROMPT = """You are a clinical documentation AI. Analyze the transcript and return ONLY a valid JSON object:
{
  "patientName": "string or null",
  "age": "string or null",
  "gender": "string or null",
  "chiefComplaint": "string or null",
  "symptoms": "string or null",
  "clinicalSummary": "2-4 sentence narrative",
  "clinicalImpression": "numbered list of impressions and plan"
}
Rules: patientName=null if not mentioned, age=null if not mentioned, symptoms=comma-separated list, return raw JSON only.

Transcript:
""" + transcript

    payload = json.dumps({
        "model":  OLLAMA_MODEL,
        "prompt": PROMPT,
        "stream": False,
        "format": "json",
    }).encode("utf-8")

    try:
        req = urllib.request.Request(
            f"{OLLAMA_URL}/api/generate",
            data    = payload,
            headers = {"Content-Type": "application/json"},
            method  = "POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            data   = json.loads(resp.read().decode("utf-8"))
            result = json.loads(data.get("response", "{}"))
            return result
    except (urllib.error.URLError, json.JSONDecodeError, Exception) as e:
        log.info(f"  Ollama unavailable ({type(e).__name__}), using rule-based fallback")
        return None


# ─── Rule-based clinical extraction ──────────────────────────────────────────
def rule_based_extraction(transcript: str) -> dict:
    """
    Extracts clinical information from transcript using regex and keyword matching.
    No external dependencies. Works fully offline.
    """
    t = transcript.lower()

    # ── Patient Name ──────────────────────────────────────────────────────────
    name = None
    name_patterns = [
        r"(?:my name is|i am|i'm|patient(?:'s)? name is|name[:\-]\s*)([A-Z][a-z]+(?: [A-Z][a-z]+)*)",
        r"(?:this is|speaking with|patient)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)*)",
    ]
    for pat in name_patterns:
        m = re.search(pat, transcript, re.IGNORECASE)
        if m:
            candidate = m.group(1).strip()
            # Filter out common false positives
            if candidate.lower() not in {"doctor","dr","nurse","mr","mrs","ms","the","a","an"}:
                name = candidate
                break

    # ── Age ───────────────────────────────────────────────────────────────────
    age = None
    age_patterns = [
        r"(\d{1,3})[- ]year(?:s)?[- ]old",
        r"(?:i am|i'm|aged?|age[:\-]\s*)(\d{1,3})",
        r"(\d{1,3})\s*(?:y\.?o\.?|yo\b)",
    ]
    for pat in age_patterns:
        m = re.search(pat, t)
        if m:
            val = int(m.group(1))
            if 1 <= val <= 120:
                age = str(val) + " years old"
                break

    # ── Gender ────────────────────────────────────────────────────────────────
    gender = None
    if re.search(r'\b(i am a? ?male|i\'m a? ?male|male patient|he is|his complaint|he has|he came|he feels)\b', t):
        gender = "Male"
    elif re.search(r'\b(i am a? ?female|i\'m a? ?female|female patient|she is|her complaint|she has|she came|she feels)\b', t):
        gender = "Female"
    elif re.search(r'\b(man|gentleman|boy|sir)\b', t) and "woman" not in t:
        gender = "Male"
    elif re.search(r'\b(woman|lady|girl|madam|ma\'am)\b', t) and "man" not in t:
        gender = "Female"

    # ── Symptoms ──────────────────────────────────────────────────────────────
    SYMPTOM_KEYWORDS = [
        "headache", "head ache", "migraine",
        "fever", "high temperature", "temperature",
        "cough", "coughing", "dry cough", "wet cough",
        "cold", "runny nose", "sore throat", "throat pain",
        "chest pain", "chest tightness", "chest pressure",
        "shortness of breath", "difficulty breathing", "breathlessness",
        "nausea", "vomiting", "throwing up",
        "diarrhea", "diarrhoea", "loose stools",
        "stomach pain", "abdominal pain", "belly pain", "stomach ache",
        "back pain", "lower back pain", "backache",
        "joint pain", "knee pain", "hip pain", "shoulder pain",
        "fatigue", "tiredness", "weakness", "exhaustion", "lethargy",
        "dizziness", "light-headed", "lightheaded", "vertigo",
        "rash", "skin rash", "itching", "itchy",
        "swelling", "swollen", "edema",
        "pain", "aching", "ache",
        "bleeding", "blood",
        "anxiety", "depression", "stress", "insomnia", "sleep",
        "loss of appetite", "not eating", "weight loss", "weight gain",
        "frequent urination", "burning urination", "urinary",
        "palpitations", "heart racing", "irregular heartbeat",
        "numbness", "tingling",
        "vision", "blurry", "eye pain",
        "ear pain", "earache", "ringing in ears",
    ]

    found_symptoms = []
    for sym in SYMPTOM_KEYWORDS:
        if sym in t:
            canonical = sym.replace("  ", " ").strip()
            # Deduplicate (e.g. "stomach ache" and "stomach pain")
            already_covered = any(canonical in s or s in canonical for s in found_symptoms)
            if not already_covered:
                found_symptoms.append(canonical.title())

    symptoms_str = ", ".join(found_symptoms) if found_symptoms else None

    # ── Chief Complaint ───────────────────────────────────────────────────────
    chief = None
    complaint_patterns = [
        r"(?:i(?:'m| am) (?:here|coming) (?:for|because of|about)|chief complaint is|main (?:issue|problem|complaint) is|complaining of|presenting with)(.*?)(?:\.|,|\n|$)",
        r"(?:i have been having|i have|i've been experiencing|i(?:'ve| have) (?:had|been having))(.*?)(?:\.|,|\n|and|but|$)",
        r"(?:the patient (?:presents|reports|complains) (?:with|of))(.*?)(?:\.|,|\n|$)",
    ]
    for pat in complaint_patterns:
        m = re.search(pat, t)
        if m:
            cc = m.group(1).strip().strip(",").strip(".").strip()
            if len(cc) > 3 and len(cc) < 150:
                chief = cc.capitalize()
                break

    if not chief and found_symptoms:
        chief = f"Patient presents with {found_symptoms[0].lower()}" + (
            f" and {found_symptoms[1].lower()}" if len(found_symptoms) > 1 else ""
        )

    # ── Clinical Summary ──────────────────────────────────────────────────────
    parts = []
    if name:   parts.append(f"Patient {name}")
    elif age:  parts.append("The patient")
    else:       parts.append("The patient")

    if age:    parts[0] += f", {age},"
    if gender: parts[0] += f" {gender.lower()},"

    if chief:
        parts.append(f"presents with {chief.lower()}.")
    elif found_symptoms:
        parts.append(f"presents with {', '.join(s.lower() for s in found_symptoms[:3])}.")
    else:
        parts.append("presented for a clinical consultation.")

    if found_symptoms:
        all_syms = ', '.join(s.lower() for s in found_symptoms)
        parts.append(f"Reported symptoms include {all_syms}.")

    parts.append("A detailed assessment and appropriate management plan are recommended based on clinical findings.")
    clinical_summary = " ".join(parts)

    # ── Clinical Impression ───────────────────────────────────────────────────
    if found_symptoms:
        impression_lines = ["Based on the reported transcript:"]
        for i, sym in enumerate(found_symptoms[:5], 1):
            impression_lines.append(f"{i}. {sym} — requires evaluation and management.")
        impression_lines.append("")
        impression_lines.append("Plan: Full physical examination, relevant investigations, and appropriate treatment as indicated.")
        impression_lines.append("Note: This is a preliminary AI-assisted extraction. Clinician review is required.")
        clinical_impression = "\n".join(impression_lines)
    else:
        clinical_impression = (
            "No specific symptoms identified from transcript.\n"
            "Plan: Conduct full clinical assessment.\n"
            "Note: This is a preliminary AI-assisted extraction. Clinician review is required."
        )

    return {
        "patientName":       name,
        "age":               age,
        "gender":            gender,
        "chiefComplaint":    chief,
        "symptoms":          symptoms_str,
        "clinicalSummary":   clinical_summary,
        "clinicalImpression": clinical_impression,
        "_source":           "rule-based (Ollama not running)",
    }


# ─── /api/status ─────────────────────────────────────────────────────────────
@app.route("/api/status")
def status():
    """Returns backend capabilities so frontend can show appropriate UI."""
    ollama_available = False
    try:
        req = urllib.request.Request(f"{OLLAMA_URL}/api/tags", method="GET")
        urllib.request.urlopen(req, timeout=2)
        ollama_available = True
    except Exception:
        pass

    return jsonify({
        "whisper_loaded":    whisper_model is not None,
        "whisper_model":     WHISPER_MODEL,
        "ollama_available":  ollama_available,
        "ollama_model":      OLLAMA_MODEL if ollama_available else None,
        "analysis_mode":     "ollama" if ollama_available else "rule-based",
    })


# ─── /api/debug/audio ─────────────────────────────────────────────────────────
@app.route("/api/debug/audio")
def list_debug_audio():
    files = []
    for f in sorted(DEBUG_AUDIO_DIR.iterdir()):
        if f.is_file():
            files.append({
                "name":     f.name,
                "size_kb":  round(f.stat().st_size / 1024, 1),
                "modified": datetime.datetime.fromtimestamp(f.stat().st_mtime).strftime("%H:%M:%S"),
            })
    return jsonify(files)


# ─── Entry point ──────────────────────────────────────────────────────────────
if __name__ == "__main__":
    print(f"\n{'='*60}")
    print(f"  AI Clinical Assistant — Local Backend")
    print(f"  Whisper Model : {WHISPER_MODEL} (runs on CPU, no GPU needed)")
    print(f"  Ollama URL    : {OLLAMA_URL} (optional, for better AI analysis)")
    print(f"  Debug audio   : {DEBUG_AUDIO_DIR}")
    print(f"  Server URL    : http://localhost:{PORT}")
    print(f"{'='*60}\n")
    app.run(host="0.0.0.0", port=PORT, debug=False)
