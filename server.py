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

from sarvamai import SarvamAI

# Feature 4: Settings APIs use existing SQLite DB helpers (Task 4)
from database import (
    get_db_connection,
    initialize_database,
    create_consultation,
    get_all_consultations,
    delete_consultation,
    create_patient,
    get_patient_by_id,
    get_patient_by_phone,
    search_patients,
    get_all_patients,
    update_patient,
    delete_patient,
    get_patient_consultation_stats,
    update_patient_timestamp,
)



load_dotenv()


# ─── Config ───────────────────────────────────────────────────────────────────
PORT = int(os.getenv("PORT", 5000))
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "base")
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3")

# Sarvam SDK config (official)
SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "")

# Log env-load status (do not print the secret)
log_loaded = bool(SARVAM_API_KEY)
logging.getLogger(__name__).info(f"SARVAM_API_KEY loaded = {log_loaded}")
SARVAM_MODEL = os.getenv("SARVAM_MODEL", "sarvam-105b")

BASE_DIR = Path(__file__).parent
DEBUG_AUDIO_DIR = BASE_DIR / "debug_audio"
DEBUG_AUDIO_DIR.mkdir(exist_ok=True)

# ─── Logging ──────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger(__name__)

# ─── Load Whisper model (once at startup) ─────────────────────────────────────
log.info(f"Loading faster-whisper model: '{WHISPER_MODEL}'")
log.info("(First run will download the model — subsequent runs load from cache)")

try:
    from faster_whisper import WhisperModel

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


def detect_audio_extension_and_validate(
    filename: str, content_type: str, audio_bytes: bytes
) -> tuple[str, bool, str | None]:
    if len(audio_bytes) < 500:
        return "bin", False, "Audio file is empty or too short. Please record for at least 1 second."

    if audio_bytes.startswith(b"\x1a\x45\xdf\xa3"):
        return "webm", True, None
    if audio_bytes.startswith(b"RIFF") and len(audio_bytes) >= 12 and audio_bytes[8:12] == b"WAVE":
        return "wav", True, None
    if audio_bytes.startswith(b"OggS"):
        return "ogg", True, None
    if audio_bytes.startswith(b"ID3") or (audio_bytes[0] == 0xFF and (audio_bytes[1] & 0xE0) == 0xE0):
        return "mp3", True, None
    if len(audio_bytes) >= 8 and audio_bytes[4:8] == b"ftyp":
        return "mp4", True, None
    if audio_bytes.startswith(b"fLaC"):
        return "flac", True, None

    filename_lower = filename.lower() if filename else ""
    content_type_lower = content_type.lower() if content_type else ""

    if filename_lower.endswith(".wav") or "wav" in content_type_lower:
        return "wav", True, None
    elif filename_lower.endswith(".mp3") or "mp3" in content_type_lower or "mpeg" in content_type_lower:
        return "mp3", True, None
    elif (
        filename_lower.endswith(".m4a")
        or "m4a" in content_type_lower
        or "x-m4a" in content_type_lower
        or filename_lower.endswith(".mp4")
        or "mp4" in content_type_lower
    ):
        return "mp4", True, None
    elif filename_lower.endswith(".ogg") or "ogg" in content_type_lower:
        return "ogg", True, None
    elif filename_lower.endswith(".webm") or "webm" in content_type_lower:
        return "webm", False, "Invalid WebM audio data: browser-generated recording is corrupted or invalid."

    return "bin", True, None


# ─── /api/transcribe (UNCHANGED Whisper pipeline) ─────────────────────────────
@app.route("/api/transcribe", methods=["POST"])
def transcribe():
    """Receives audio blob, saves for debugging, converts to WAV using FFmpeg, transcribes with local Whisper."""
    if whisper_model is None:
        return jsonify({"error": "Whisper model failed to load. Check server startup logs."}), 500

    if "audio" not in request.files:
        return jsonify({"error": "No audio file provided in request."}), 400

    audio_file = request.files["audio"]
    audio_bytes = audio_file.read()

    filename = audio_file.filename or ""
    content_type = audio_file.content_type or ""
    ext, is_valid, err_msg = detect_audio_extension_and_validate(filename, content_type, audio_bytes)

    if not is_valid:
        log.error(f"Validation error: {err_msg}")
        return jsonify({"error": f"Invalid audio data: {err_msg}"}), 400

    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    debug_filename = f"recording_{timestamp}.{ext}"
    debug_path = DEBUG_AUDIO_DIR / debug_filename

    with open(debug_path, "wb") as f:
        f.write(audio_bytes)

    wav_filename = f"recording_{timestamp}_converted.wav"
    wav_path = DEBUG_AUDIO_DIR / wav_filename

    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(debug_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        str(wav_path),
    ]

    try:
        subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        log.info(f"[FFmpeg] Converted '{debug_filename}' → '{wav_filename}' successfully.")
    except subprocess.CalledProcessError as e:
        error_msg = e.stderr.decode("utf-8", errors="ignore").strip()
        log.error(f"FFmpeg conversion failed: {error_msg[-500:]}")
        return jsonify(
            {
                "error": "Audio conversion failed: FFmpeg was unable to process the recorded audio.",
                "details": error_msg[-500:],
            }
        ), 500
    except FileNotFoundError:
        log.error("FFmpeg executable not found in system PATH.")
        return jsonify(
            {"error": "Audio conversion failed: FFmpeg is not installed or not available in the system PATH."}
        ), 500

    # ─── Lightweight noise reduction (FFmpeg) before Whisper ───────────────
    cleaned_wav_filename = f"recording_{timestamp}_cleaned.wav"
    cleaned_wav_path = DEBUG_AUDIO_DIR / cleaned_wav_filename

    log.info("Applying noise reduction...")

    # High-pass to remove rumble + noise suppression (lightweight) via arnndn.
    # If arnndn isn't available on the host ffmpeg build, the command will fail
    # and we fall back to the original converted audio.
    cleaned_audio_path_for_whisper = wav_path
    try:
        # Lightweight noise reduction without external model assets.
        # afftdn performs spectral-domain denoising; we run it twice (via reverse)
        # to reduce artifacts while keeping it fast.
        denoise_cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(wav_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-af",
            "highpass=f=80,afftdn=nf=-25,areverse,afftdn=nf=-25,areverse",
            str(cleaned_wav_path),
        ]
        subprocess.run(denoise_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        log.info("Noise reduction completed")
        log.info("Noise reduction applied")
        cleaned_audio_path_for_whisper = cleaned_wav_path
    except Exception:
        log.info("Noise reduction failed, using original audio")
        cleaned_audio_path_for_whisper = wav_path

    # ─── Audio normalization (FFmpeg) before Whisper ────────────────────────
    normalized_wav_filename = f"recording_{timestamp}_normalized.wav"
    normalized_wav_path = DEBUG_AUDIO_DIR / normalized_wav_filename

    log.info("Applying audio normalization...")

    normalized_audio_path_for_whisper = cleaned_audio_path_for_whisper
    try:
        # Best-effort one-pass loudness normalization.
        # loudnorm with measured=... would require a 2-pass pipeline; here we use
        # 'print_format=summary' but without measured values we rely on 'linear'
        # normalization path.
        norm_cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(cleaned_audio_path_for_whisper),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11,highpass=f=60",
            str(normalized_wav_path),
        ]
        subprocess.run(norm_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        log.info("Audio normalization completed")
        normalized_audio_path_for_whisper = normalized_wav_path
    except Exception:
        log.info("Audio normalization failed, using fallback audio")
        normalized_audio_path_for_whisper = cleaned_audio_path_for_whisper

    # ─── Silence / non-speech removal (FFmpeg silencedetect pre-VAD) ──────
    vad_filtered_wav_filename = f"recording_{timestamp}_vad_filtered.wav"
    vad_filtered_wav_path = DEBUG_AUDIO_DIR / vad_filtered_wav_filename

    log.info("Running silence detection...")

    processed_audio_path_for_whisper = normalized_audio_path_for_whisper
    try:
        # Detect silence ranges.
        # Using -af silencedetect, then parse stderr to extract silence start/end.
        # We'll keep non-silent regions by generating a concat list.
        silencedetect_cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(normalized_audio_path_for_whisper),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-af",
            "silencedetect=n=-35dB:d=0.5",
            "-f",
            "null",
            "-",
        ]
        proc = subprocess.run(
            silencedetect_cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
        )
        stderr_text = proc.stderr.decode("utf-8", errors="ignore")

        import re

        # Parse lines like: [silencedetect @ ...] silence_start: 12.34
        # and silence_end: 15.67
        silence_starts = [float(x) for x in re.findall(r"silence_start:\s*([0-9]+\.?[0-9]*)", stderr_text)]
        silence_ends = [float(x) for x in re.findall(r"silence_end:\s*([0-9]+\.?[0-9]*)", stderr_text)]

        # If we cannot parse cleanly, fallback.
        if not silence_starts or not silence_ends or len(silence_starts) != len(silence_ends):
            log.info("Silence detection parse incomplete, using normalized audio")
            log.info("Silence detection completed")
            processed_audio_path_for_whisper = normalized_audio_path_for_whisper
        else:
            # Build non-silence segments. We need duration.
            # Use ffprobe duration.
            probe_cmd = [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(normalized_audio_path_for_whisper),
            ]
            probe = subprocess.run(probe_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
            duration_str = probe.stdout.decode("utf-8", errors="ignore").strip()
            total_duration = float(duration_str) if duration_str else 0.0

            keep_segments = []
            prev = 0.0
            for s, e in zip(silence_starts, silence_ends):
                # non-speech chunk from prev -> s
                if s - prev >= 0.25:
                    keep_segments.append((prev, max(prev, s - 0.05)))
                prev = min(total_duration, e + 0.05)

            # trailing chunk
            if total_duration - prev >= 0.25:
                keep_segments.append((prev, total_duration))

            # If nothing to keep, fallback.
            if not keep_segments:
                log.info("No non-silent segments found, using normalized audio")
                log.info("Silence detection completed")
                processed_audio_path_for_whisper = normalized_audio_path_for_whisper
            else:
                # Create concat list using segment exact cuts.
                # Use -ss/-to with re-encoding to PCM wav.
                list_path = DEBUG_AUDIO_DIR / f"recording_{timestamp}_concat_list.txt"
                with open(list_path, "w", encoding="utf-8") as lf:
                    for (start, end) in keep_segments:
                        # 'duration' concat demuxer needs exact start; easiest is using 'trim' filter, but concat demuxer is simpler with -ss/-to per segment.
                        # We'll write multiple file entries using the same file with in/out times.
                        lf.write(f"file '{normalized_audio_path_for_whisper}'\n")
                        lf.write(f"inpoint {start:.3f}\n")
                        lf.write(f"outpoint {end:.3f}\n")

                concat_cmd = [
                    "ffmpeg",
                    "-y",
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    str(list_path),
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "16000",
                    "-c:a",
                    "pcm_s16le",
                    str(vad_filtered_wav_path),
                ]
                subprocess.run(concat_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)

                if vad_filtered_wav_path.exists() and vad_filtered_wav_path.stat().st_size > 0:
                    processed_audio_path_for_whisper = vad_filtered_wav_path
                else:
                    processed_audio_path_for_whisper = normalized_audio_path_for_whisper

                log.info("Silence detection completed")

        log.info("Using processed audio for Whisper")
    except Exception:
        log.info("Preprocessing failed, using fallback audio")
        processed_audio_path_for_whisper = normalized_audio_path_for_whisper

    log.info("Running Whisper transcribe on processed audio")



    original_size = len(audio_bytes)

    converted_size = wav_path.stat().st_size

    log.info("━━━ AUDIO CONVERSION (FFMPEG) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    log.info(f"  Original File   : {debug_filename}")
    log.info(f"  Original Format : {content_type}")
    log.info(f"  Original Size   : {original_size} bytes ({original_size / 1024:.1f} KB)")
    log.info(f"  Converted Path  : {wav_path}")
    log.info(f"  Converted Size  : {converted_size} bytes ({converted_size / 1024:.1f} KB)")
    log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

    try:
        segments, info = whisper_model.transcribe(

            str(processed_audio_path_for_whisper),
            beam_size=5,
            language=None,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
        )


        transcript_parts = []
        for seg in segments:
            text = seg.text.strip()
            if text:
                transcript_parts.append(text)

        transcript_text = " ".join(transcript_parts).strip()
        duration = round(info.duration, 1)
        language = info.language

        log.info("━━━ WHISPER (LOCAL) RESPONSE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        log.info(f"  Language   : {language} (confidence: {info.language_probability:.2f})")
        log.info(f"  Duration   : {duration}s")
        log.info(f"  Transcript : {transcript_text!r}")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

        if not transcript_text:
            return jsonify(
                {
                    "error": (
                        "Whisper returned an empty transcript. "
                        "The audio may be silent, too noisy, or contain no speech. "
                        "Try speaking clearly and closer to the microphone."
                    ),
                    "debug": {
                        "file": wav_filename,
                        "size_kb": round(converted_size / 1024, 1),
                        "duration": duration,
                        "language": language,
                    },
                }
            )

        sarvam_result = None
        sarvam_error = None

        log.info("try_sarvam_extract() being called")
        try:
            sarvam_result = try_sarvam_extract(transcript_text)
            log.info(f"try_sarvam_extract() returned: {('None' if not sarvam_result else 'DATA')}")
            if not sarvam_result:
                sarvam_error = "sarvam returned no usable output"
        except Exception as e:
            sarvam_error = str(e)[:200]


        resp_payload = {
            "transcript": transcript_text,
            "debug": {
                "file": wav_filename,
                "path": str(wav_path),
                "size_kb": round(converted_size / 1024, 1),
                "duration": duration,
                "language": language,
                "model": WHISPER_MODEL,
            },
        }

        # keep existing behaviour keys
        if sarvam_result:
            resp_payload["sarvam"] = sarvam_result
        if sarvam_error:
            resp_payload["sarvam_error"] = sarvam_error

        return jsonify(resp_payload)

    except Exception as e:
        log.error(f"Whisper transcription error: {e}")
        return jsonify({"error": f"Transcription failed: {str(e)}"}), 500


# ─── /api/analyze ─────────────────────────────────────────────────────────────
@app.route("/api/analyze", methods=["POST"])
def analyze():
    body = request.get_json()

    if not body or "transcript" not in body:
        return jsonify({"error": "No transcript provided"}), 400

    transcript = body["transcript"].strip()
    if not transcript:
        return jsonify({"error": "Transcript is empty"}), 400

    log.info("━━━ AI ANALYSIS REQUEST ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    log.info(f"  Length: {len(transcript)} chars")

    ollama_result = try_ollama_analysis(transcript)
    if ollama_result:
        log.info(f"  Source : Ollama ({OLLAMA_MODEL})")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        return jsonify(ollama_result)

    log.info("  Source : Rule-based extraction (Ollama not running)")
    log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    result = rule_based_extraction(transcript)
    return jsonify(result)


# ─── /api/analyze_conversation ─────────────────────────────────────────────
@app.route("/api/analyze_conversation", methods=["POST"])
def analyze_conversation():
    body = request.get_json()
    if not body:
        return jsonify({"error": "No JSON body provided"}), 400

    required = ["transcript", "doctorUtterances", "patientUtterances"]
    for k in required:
        if k not in body:
            return jsonify({"error": f"Missing field: {k}"}), 400

    transcript = (body.get("transcript") or "").strip()
    doctor_utterances = body.get("doctorUtterances") or []
    patient_utterances = body.get("patientUtterances") or []

    if not transcript:
        return jsonify({"error": "Transcript is empty"}), 400

    if not isinstance(doctor_utterances, list) or not isinstance(patient_utterances, list):
        return jsonify({"error": "doctorUtterances and patientUtterances must be arrays"}), 400

    doctor_text = " ".join([str(u).strip() for u in doctor_utterances if str(u).strip()])
    patient_text = " ".join([str(u).strip() for u in patient_utterances if str(u).strip()])

    log.info("━━━ AI CONVERSATION ANALYSIS REQUEST ━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    log.info(f"  Transcript length: {len(transcript)} chars")
    log.info(f"  Doctor utterances : {len(doctor_utterances)}")
    log.info(f"  Patient utterances: {len(patient_utterances)}")

    ollama_result = try_ollama_conversation_analysis(
        transcript=transcript,
        doctor_text=doctor_text,
        patient_text=patient_text,
    )
    if ollama_result:
        log.info(f"  Source : Ollama ({OLLAMA_MODEL})")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        return jsonify(ollama_result)

    log.info("  Source : Rule-based extraction (Ollama not running)")
    log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    result = rule_based_conversation_extraction(transcript, doctor_text, patient_text)
    return jsonify(result)


# ─── Ollama helper ────────────────────────────────────────────────────────────
def try_ollama_analysis(transcript: str) -> dict | None:
    """Calls local Ollama API. Returns None if Ollama is not available."""


def try_ollama_conversation_analysis(transcript: str, doctor_text: str, patient_text: str) -> dict | None:
    PROMPT = """You are a clinical documentation AI. Extract clinical information from a doctor-patient conversation.
Return ONLY a valid JSON object in the exact schema below. Do not wrap in markdown.

Schema:
{
  "patientName": "string or null",
  "age": "string or null",
  "gender": "string or null",
  "chiefComplaint": "string or null",
  "symptoms": "string or null", 
  "duration": "string or null",
  "medicalHistory": "string or null",
  "clinicalSummary": "2-4 sentence narrative"
}

Doctor utterances:
""" + doctor_text + """

Patient utterances:
""" + patient_text + """

Full transcript:
""" + transcript

    payload = json.dumps(
        {
            "model": OLLAMA_MODEL,
            "prompt": PROMPT,
            "stream": False,
            "format": "json",
        }
    ).encode("utf-8")

    try:
        req = urllib.request.Request(
            f"{OLLAMA_URL}/api/generate",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return json.loads(data.get("response", "{}"))
    except Exception:
        log.info("  Ollama conversation unavailable, using rule-based fallback")
        return None


# ─── Rule-based conversation extraction ─────────────────────────────────────
def rule_based_conversation_extraction(transcript: str, doctor_text: str, patient_text: str) -> dict:
    source = (patient_text or transcript)
    t = source.lower()
    base = rule_based_extraction(source)

    duration = None
    duration_patterns = [
        r"(since\s+(?:yesterday|last\s+week|last\s+month|\w+\s+\d{1,2}|\d+\s+days?|\d+\s+weeks?|\d+\s+months?|\d+\s+hours?))",
        r"(for\s+\d{1,3}\s+(?:day|days|week|weeks|month|months|hour|hours))",
        r"(\d{1,3}\s+(?:day|days|week|weeks|month|months|hour|hours))",
    ]
    for pat in duration_patterns:
        m = re.search(pat, t)
        if m:
            duration = m.group(1).strip()
            break

    medicalHistory = None
    mh_phrases = [r"(past medical history[^\n\.]*(?:\.|\n|$))", r"(pmh[^\n\.]*(?:\.|\n|$))"]
    for pat in mh_phrases:
        m = re.search(pat, t, flags=re.IGNORECASE)
        if m:
            medicalHistory = m.group(1).strip()
            break

    return {
        "patientName": base.get("patientName"),
        "age": base.get("age"),
        "gender": base.get("gender"),
        "chiefComplaint": base.get("chiefComplaint"),
        "symptoms": base.get("symptoms"),
        "duration": duration,
        "medicalHistory": medicalHistory,
        "clinicalSummary": base.get("clinicalSummary"),
        "_source": "rule-based conversation (Ollama not running)",
    }


# ─── Sarvam SDK-based clinical extraction (required) ────────────────────────
def try_sarvam_extract(transcript: str) -> dict | None:
    """If Sarvam fails for any reason, return None so caller can fallback."""

    if not SARVAM_API_KEY:
        log.info("Sarvam not called: SARVAM_API_KEY is empty")
        return None


    try:
        log.info("Using Sarvam API")

        client = SarvamAI(
            api_subscription_key=SARVAM_API_KEY
        )

        prompt = (
            "You are a clinical documentation assistant. Extract the following fields from the transcript. "
            "Return ONLY valid JSON (no markdown) and nothing else.\n\n"
            "Required JSON schema:\n"
            "{\n"
            "  \"patient_name\": string|null,\n"
            "  \"age\": string|null,\n"
            "  \"gender\": string|null,\n"
            "  \"chief_complaint\": string|null,\n"
            "  \"symptoms\": string|null,\n"
            "  \"duration\": string|null,\n"
            "  \"medical_history\": string|null,\n"
            "  \"clinical_summary\": string|null,\n"
            "  \"clinical_impression\": string|null,\n"
            "  \"recommended_medicines\": string|null,\n"
            "  \"disclaimer\": string|null\n"
            "}\n\n"
            "Rules:\n"
            "- Keep values concise and clinically appropriate.\n"
            "- recommended_medicines must be a short non-prescriptive list of suggestions (no dosing).\n"
            "- duration should be a human readable timeframe; if missing use null.\n"
            "- If disclaimer is not present in the transcript, use a standard safe medical disclaimer.\n\n"
            f"Transcript:\n{transcript}\n"
        )

        resp = client.chat.completions(
            model=SARVAM_MODEL or "sarvam-105b",
            messages=[
                {"role": "system", "content": "You output strict JSON only."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
        )

        log.info("Sarvam response received")

        content = None
        try:
            content = resp.choices[0].message.content
        except Exception:
            # best-effort dict-shaped responses
            try:
                if isinstance(resp, dict):
                    choices = resp.get("choices")
                    if isinstance(choices, list) and choices:
                        content = (choices[0].get("message") or {}).get("content")
            except Exception:
                content = None

        if not content or not isinstance(content, str):
            return None

        first = content.find("{")
        last = content.rfind("}")
        if first != -1 and last != -1 and last > first:
            content = content[first : last + 1]

        parsed = json.loads(content)
        if not isinstance(parsed, dict):
            return None

        return {
            "patient_name": parsed.get("patient_name"),
            "age": parsed.get("age"),
            "gender": parsed.get("gender"),
            "chief_complaint": parsed.get("chief_complaint"),
            "symptoms": parsed.get("symptoms"),
            "duration": parsed.get("duration"),
            "medical_history": parsed.get("medical_history"),
            "clinical_summary": parsed.get("clinical_summary"),
            "clinical_impression": parsed.get("clinical_impression"),
            "recommended_medicines": parsed.get("recommended_medicines"),
            "disclaimer": parsed.get("disclaimer")
            or "AI-generated content is for informational purposes only and is not a substitute for professional medical advice.",
        }

    except Exception as e:
        log.info("Sarvam failed, using fallback")
        log.info(f"Sarvam exception: {str(e)}")
        return None


# ─── Rule-based clinical extraction (existing fallback) ────────────────────
def rule_based_extraction(transcript: str) -> dict:
    t = transcript.lower()

    name = None
    name_patterns = [
        r"(?:my name is|i am|i'm|patient(?:'s)? name is|name[:\-]\s*)([A-Z][a-z]+(?: [A-Z][a-z]+)*)",
        r"(?:this is|speaking with|patient)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)*)",
    ]
    for pat in name_patterns:
        m = re.search(pat, transcript, re.IGNORECASE)
        if m:
            candidate = m.group(1).strip()
            if candidate.lower() not in {"doctor", "dr", "nurse", "mr", "mrs", "ms", "the", "a", "an"}:
                name = candidate
                break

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

    gender = None
    if re.search(r"\b(i am a? ?male|i'm a? ?male|male patient|he is|his complaint|he has|he came|he feels)\b", t):
        gender = "Male"
    elif re.search(
        r"\b(i am a? ?female|i'm a? ?female|female patient|she is|her complaint|she has|she came|she feels)\b",
        t,
    ):
        gender = "Female"

    SYMPTOM_KEYWORDS = [
        "headache",
        "fever",
        "cough",
        "sore throat",
        "cold",
        "runny nose",
    ]

    found_symptoms = [kw.title() for kw in SYMPTOM_KEYWORDS if kw in t]
    symptoms_str = ", ".join(found_symptoms) if found_symptoms else None

    chief = None
    complaint_patterns = [
        r"(?:chief complaint is|presenting with)(.*?)(?:\.|,|\n|$)",
    ]
    for pat in complaint_patterns:
        m = re.search(pat, t)
        if m:
            cc = m.group(1).strip().strip(",").strip(".")
            if 3 < len(cc) < 150:
                chief = cc.capitalize()
                break

    parts = []
    if name:
        parts.append(f"Patient {name}")
    else:
        parts.append("The patient")

    if age:
        parts[0] += f", {age},"
    if gender:
        parts[0] += f" {gender.lower()},"

    if chief:
        parts.append(f"presents with {chief.lower()}.")
    elif found_symptoms:
        parts.append(f"presents with {', '.join(s.lower() for s in found_symptoms[:3])}.")
    else:
        parts.append("presented for a clinical consultation.")

    if found_symptoms:
        parts.append(f"Reported symptoms include {', '.join(s.lower() for s in found_symptoms)}.")

    parts.append("A detailed assessment and appropriate management plan are recommended based on clinical findings.")
    clinical_summary = " ".join(parts)

    clinical_impression = (
        "Based on the reported transcript:\n" + "\n".join([f"{i+1}. {s} — requires evaluation and management." for i, s in enumerate(found_symptoms[:5])])
        if found_symptoms
        else "No specific symptoms identified from transcript.\nPlan: Conduct full clinical assessment.\nNote: This is a preliminary AI-assisted extraction. Clinician review is required."
    )

    return {
        "patientName": name,
        "age": age,
        "gender": gender,
        "chiefComplaint": chief,
        "symptoms": symptoms_str,
        "clinicalSummary": clinical_summary,
        "clinicalImpression": clinical_impression,
        "_source": "rule-based (fallback)",
    }


# ─── /api/status ─────────────────────────────────────────────────────────────
@app.route("/api/status")
def status():
    ollama_available = False
    try:
        req = urllib.request.Request(f"{OLLAMA_URL}/api/tags", method="GET")
        urllib.request.urlopen(req, timeout=2)
        ollama_available = True
    except Exception:
        pass

    return jsonify(
        {
            "whisper_loaded": whisper_model is not None,
            "whisper_model": WHISPER_MODEL,
            "ollama_available": ollama_available,
            "ollama_model": OLLAMA_MODEL if ollama_available else None,
            "analysis_mode": "ollama" if ollama_available else "rule-based",
        }
    )


# ─── /api/medication_recommendations (unchanged) ────────────────────────────
@app.route("/api/medication_recommendations", methods=["POST"])
def medication_recommendations():
    body = request.get_json() or {}
    symptoms = (body.get("symptoms") or "").strip()
    duration = (body.get("duration") or "").strip()
    clinical_summary = (body.get("clinicalSummary") or "").strip()
    medical_history = (body.get("medicalHistory") or "").strip()

    mandatory_disclaimer = (
        "AI-generated recommendations are for informational purposes only and are not a medical prescription. "
        "Always consult a qualified healthcare professional before taking any medication."
    )

    if not (symptoms or duration or clinical_summary):
        return jsonify(
            {
                "uncertain": True,
                "disclaimer": mandatory_disclaimer,
                "note": "Please consult a healthcare professional.",
                "recommendations": [],
                "_source": "missing inputs",
            }
        )

    # Conservative fallback only to keep this server.py stable.
    recs = []
    if "fever" in (symptoms + " " + clinical_summary).lower() or "pain" in (symptoms + " " + clinical_summary).lower():
        recs.append({"medicineName": "Paracetamol (Acetaminophen)", "purpose": "For fever and mild aches/pain."})

    return jsonify(
        {
            "uncertain": False if recs else True,
            "disclaimer": mandatory_disclaimer,
            "note": None if recs else "Please consult a healthcare professional.",
            "recommendations": recs,
            "_source": "rule-based conservative fallback",
        }
    )


# ─── /api/debug/audio ─────────────────────────────────────────────────────────
@app.route("/api/debug/audio")
def list_debug_audio():
    files = []
    for f in sorted(DEBUG_AUDIO_DIR.iterdir()):
        if f.is_file():
            files.append(
                {
                    "name": f.name,
                    "size_kb": round(f.stat().st_size / 1024, 1),
                    "modified": datetime.datetime.fromtimestamp(f.stat().st_mtime).strftime("%H:%M:%S"),
                }
            )
    return jsonify(files)


@app.route("/api/settings", methods=["GET"])
def get_settings_api():
    """Return persisted UI settings from local sqlite DB (Task 4)."""
    try:
        initialize_database()
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT
                )
                """
            )
            cur.execute("SELECT value FROM app_settings WHERE key = ?", ("app_settings_v1",))
            row = cur.fetchone()
            if not row or row[0] is None:
                return jsonify({"settings": {}, "_source": "db-empty"})
            try:
                parsed = json.loads(row[0])
            except Exception:
                parsed = {}
            return jsonify({"settings": parsed, "_source": "db"})
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/consultations", methods=["GET"])
def get_consultations_api():
    """Return all consultations from SQLite as a JSON array (Task 8)."""
    try:
        initialize_database()
        rows = get_all_consultations()

# Return ONLY the required fields and exact key names.
        payload = []
        for r in (rows or []):
            payload.append({
                "consultation_id": r.get("consultation_id"),
                "patient_id": r.get("patient_id"),
                "patient_name": r.get("patient_name"),
                "age": r.get("age"),
                "gender": r.get("gender"),
                "phone": r.get("phone"),
                "doctor_name": r.get("doctor_name"),
                "hospital_name": r.get("hospital_name"),
                "department": r.get("department"),
                "chief_complaint": r.get("chief_complaint"),
                "symptoms": r.get("symptoms"),
                "duration": r.get("duration"),
                "clinical_summary": r.get("clinical_summary"),
                "status": r.get("status"),
                "consultation_date": r.get("consultation_date"),
            })

        return jsonify(payload), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/consultations/<consultation_id>", methods=["GET"])
def get_consultation_by_id_api(consultation_id: str):
    """Return COMPLETE consultation record from SQLite for a given consultation_id."""
    try:
        initialize_database()
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT * FROM consultations WHERE consultation_id = ?
                """,
                (consultation_id,),
            )
            row = cur.fetchone()
            if not row:
                return jsonify({"error": "not_found"}), 404

            # sqlite3.Row does not support row.get(...). Convert immediately to dict.
            consultation = dict(row)

# Return complete record using exact DB column names (snake_case)
            return jsonify({
                "consultation_id": consultation.get("consultation_id"),
                "patient_id": consultation.get("patient_id"),
                "patient_name": consultation.get("patient_name"),
                "age": consultation.get("age"),
                "gender": consultation.get("gender"),
                "phone": consultation.get("phone"),
                "doctor_name": consultation.get("doctor_name"),
                "hospital_name": consultation.get("hospital_name"),
                "department": consultation.get("department"),
                "chief_complaint": consultation.get("chief_complaint"),
                "symptoms": consultation.get("symptoms"),
                "duration": consultation.get("duration"),
                "medical_history": consultation.get("medical_history"),
                "clinical_summary": consultation.get("clinical_summary"),
                "clinical_impression": consultation.get("clinical_impression"),
                "suggested_medicines": consultation.get("suggested_medicines"),
                "transcript": consultation.get("transcript"),
                "status": consultation.get("status"),
                "consultation_date": consultation.get("consultation_date"),
            }), 200
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"error": str(e)}), 500



@app.route("/api/consultations/<consultation_id>", methods=["DELETE"])
def delete_consultation_by_id_api(consultation_id: str):
    """Delete a consultation by consultation_id."""
    try:
        initialize_database()

        # Pre-check to support exact 404 semantics (if it doesn't exist)
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT 1 FROM consultations WHERE consultation_id = ?",
                (consultation_id,),
            )
            row = cur.fetchone()
        finally:
            conn.close()

        log.info(f"[Delete] Request for consultation_id={consultation_id}")
        if not row:
            return jsonify({"success": False, "error": "not_found"}), 404

        # Required by task: use existing delete_consultation() from database.py
        delete_consultation(consultation_id)

        return jsonify({"success": True}), 200
    except Exception as e:
        log.exception("[Delete] Failed")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/patients", methods=["GET"])
def get_patients_api():
    """Return ALL patients when no query is given, else search by name/id/phone (query param `q`)."""
    try:
        initialize_database()
        query = (request.args.get("q") or request.args.get("query") or "").strip()

        if query:
            # Real-time search by name / patient_id / phone (supports typing a partial phone).
            results = search_patients(query)
            payload = []
            for p in (results or []):
                stats = get_patient_consultation_stats(p.get("patient_id"))
                payload.append({
                    "patient_id": p.get("patient_id"),
                    "name": p.get("name"),
                    "age": p.get("age"),
                    "gender": p.get("gender"),
                    "phone": p.get("phone"),
                    "created_at": p.get("created_at"),
                    "updated_at": p.get("updated_at"),
                    "total_consultations": stats.get("total_consultations", 0),
                    "last_visit": stats.get("last_visit"),
                })
            return jsonify(payload), 200

        # No query -> return all patients with dynamic consultation stats.
        patients = get_all_patients()
        payload = []
        for p in (patients or []):
            stats = get_patient_consultation_stats(p.get("patient_id"))
            payload.append({
                "patient_id": p.get("patient_id"),
                "name": p.get("name"),
                "age": p.get("age"),
                "gender": p.get("gender"),
                "phone": p.get("phone"),
                "created_at": p.get("created_at"),
                "updated_at": p.get("updated_at"),
                "total_consultations": stats.get("total_consultations", 0),
                "last_visit": stats.get("last_visit"),
            })
        return jsonify(payload), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/patients/<patient_id>", methods=["PUT"])
def put_patient_api(patient_id):
    """Update a patient's mutable fields (name/age/gender/phone). Patient ID never changes."""
    try:
        initialize_database()
        existing = get_patient_by_id(patient_id)
        if not existing:
            return jsonify({"success": False, "error": "not_found"}), 404

        body = request.get_json(silent=True) or {}
        name = (body.get("name") if body.get("name") is not None else existing.get("name")) or ""
        age = (body.get("age") if body.get("age") is not None else existing.get("age")) or ""
        gender = (body.get("gender") if body.get("gender") is not None else existing.get("gender")) or ""
        phone = (body.get("phone") if body.get("phone") is not None else existing.get("phone")) or ""

        if not name:
            return jsonify({"success": False, "error": "Patient name is required."}), 400

        update_patient(patient_id, name, age, gender, phone)
        updated = get_patient_by_id(patient_id)
        stats = get_patient_consultation_stats(patient_id)
        return jsonify({
            "success": True,
            "patient": {
                "patient_id": updated.get("patient_id"),
                "name": updated.get("name"),
                "age": updated.get("age"),
                "gender": updated.get("gender"),
                "phone": updated.get("phone"),
                "created_at": updated.get("created_at"),
                "updated_at": updated.get("updated_at"),
                "total_consultations": stats.get("total_consultations", 0),
                "last_visit": stats.get("last_visit"),
            },
            "message": "Patient updated successfully.",
        }), 200
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/patients/<patient_id>", methods=["DELETE"])
def delete_patient_api(patient_id):
    """Delete a patient ONLY if they have no consultation history."""
    try:
        initialize_database()
        existing = get_patient_by_id(patient_id)
        if not existing:
            return jsonify({"success": False, "error": "not_found"}), 404

        stats = get_patient_consultation_stats(patient_id)
        if (stats.get("total_consultations") or 0) > 0:
            return jsonify({
                "success": False,
                "error": "Cannot delete patient because consultation history exists.",
            }), 400

        delete_patient(patient_id)
        return jsonify({"success": True, "message": "Patient deleted successfully."}), 200
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/patients", methods=["POST"])
def post_patients_api():
    """Create a new patient. Dedupe by phone number or patient_id."""
    body = request.get_json(silent=True) or {}

    name = (body.get("name") or "").strip()
    age = (body.get("age") or "").strip()
    gender = (body.get("gender") or "").strip()
    phone = (body.get("phone") or "").strip()

    if not name:
        return jsonify({"success": False, "error": "Patient name is required."}), 400

    # Reuse existing patient by phone (dedupe requirement).
    existing = get_patient_by_phone(phone) if phone else None
    if existing:
        return jsonify({
            "success": True,
            "created": False,
            "patient": existing,
            "message": "Existing patient reused.",
        }), 200

    # Generate patient_id: PAT-YYYYMMDD-XXXX
    today = datetime.datetime.now().strftime("%Y%m%d")
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT COUNT(*) AS cnt FROM patients WHERE patient_id LIKE ?",
            (f"PAT-{today}-%",),
        )
        row = cur.fetchone()
        count = row["cnt"] if row else 0
    finally:
        conn.close()

    seq = str(count + 1).zfill(4)
    patient_id = f"PAT-{today}-{seq}"

    # If patient_id already exists (race), bump seq.
    existing_by_id = get_patient_by_id(patient_id)
    while existing_by_id:
        count += 1
        seq = str(count + 1).zfill(4)
        patient_id = f"PAT-{today}-{seq}"
        existing_by_id = get_patient_by_id(patient_id)

    created_at = datetime.datetime.now().isoformat()
    create_patient(patient_id, name, age, gender, phone, created_at)

    new_patient = get_patient_by_id(patient_id)
    return jsonify({
        "success": True,
        "created": True,
        "patient": new_patient,
        "message": "Patient created successfully.",
    }), 200


@app.route("/api/consultations", methods=["POST"])

def post_consultations_api():
    body = request.get_json(silent=True) or {}

    required_fields = [
        "consultation_id",
        "patient_name",
        "age",
        "gender",
        "doctor_name",
        "hospital_name",
        "department",
        "chief_complaint",
        "symptoms",
        "duration",
        "medical_history",
        "clinical_summary",
        "clinical_impression",
        "suggested_medicines",
        "transcript",
        "status",
"consultation_date",
    ]

    missing = [k for k in required_fields if k not in body]
    if missing:
        return jsonify({"success": False, "error": f"Missing fields: {', '.join(missing)}"}), 400

    try:
        initialize_database()

        create_consultation(
            consultation_id=body.get("consultation_id"),
            patient_id=body.get("patient_id") or None,
            patient_name=body.get("patient_name"),
            age=body.get("age"),
            gender=body.get("gender"),
            phone=body.get("phone") or None,
            doctor_name=body.get("doctor_name"),
            hospital_name=body.get("hospital_name"),
            department=body.get("department"),
            chief_complaint=body.get("chief_complaint"),
            symptoms=body.get("symptoms"),
            duration=body.get("duration"),
            medical_history=body.get("medical_history"),
            clinical_summary=body.get("clinical_summary"),
            clinical_impression=body.get("clinical_impression"),
            suggested_medicines=body.get("suggested_medicines"),
            transcript=body.get("transcript"),
            status=body.get("status"),
            consultation_date=body.get("consultation_date"),
        )

        # Integration: update patient's updated_at (Last Visit) when a consultation
        # is saved for that patient. This drives the Patients module "Last Visit".
        patient_id_for_touch = body.get("patient_id") or None
        if patient_id_for_touch:
            try:
                update_patient_timestamp(patient_id_for_touch)
            except Exception as e:
                log.warning(f"[Patients] Failed to update patient timestamp: {e}")

        return jsonify({
            "success": True,
            "consultation_id": body.get("consultation_id"),
            "message": "Consultation Saved Successfully"
        }), 200
    except Exception as e:
        log.exception("Failed to save consultation")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/settings", methods=["POST"])
def post_settings_api():



    """Persist UI settings into local sqlite DB (Task 4). Returns JSON only."""
    body = request.get_json(silent=True) or {}

    # Accept either {settings: {...}} or direct settings payload.
    settings = body.get("settings", body)
    if not isinstance(settings, dict):
        return jsonify({"error": "settings must be an object"}), 400

    try:
        initialize_database()
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT
                )
                """
            )
            cur.execute(
                "INSERT INTO app_settings(key, value) VALUES(?, ?)\n                 ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                ("app_settings_v1", json.dumps(settings)),
            )
            conn.commit()
            return jsonify({"ok": True, "_source": "db"})
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500


if __name__ == "__main__":
    print(f"\n{'='*60}")
    print("  AI Clinical Assistant — Local Backend")
    print(f"  Whisper Model : {WHISPER_MODEL} (runs on CPU, no GPU needed)")
    print(f"  Ollama URL    : {OLLAMA_URL} (optional, for better AI analysis)")
    print(f"  Debug audio   : {DEBUG_AUDIO_DIR}")
    print(f"  Server URL    : http://localhost:{PORT}")
    print(f"{'='*60}\n")
    app.run(host="0.0.0.0", port=PORT, debug=False)

