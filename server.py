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
import base64
import tempfile
import requests
from pathlib import Path

import functools

from flask import Flask, request, jsonify, send_from_directory, send_file, session
from flask_cors import CORS
from dotenv import load_dotenv
from werkzeug.security import check_password_hash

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
    # Authentication feature
    initialize_users_database,
    seed_default_users,
    get_user_by_email,
    get_user_by_id,
    get_all_users,
    create_user,
    update_user,
    delete_user,
    reset_user_password,
update_last_login,
    change_password,
    set_user_status,
    add_audit_log,
    get_audit_logs,
)



load_dotenv()


# ─── Config ───────────────────────────────────────────────────────────────────
PORT = int(os.getenv("PORT", 5000))
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "base")
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3")

VOXTRAL_API_URL = "http://127.0.0.1:8080/v1/chat/completions"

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

# ─── Lazy Load Whisper model ──────────────────────────────────────────────────
_whisper_model_instance = None
_whisper_model_initialized = False

def get_whisper_model():
    global _whisper_model_instance, _whisper_model_initialized
    if _whisper_model_initialized:
        return _whisper_model_instance
    log.info(f"Loading faster-whisper model: '{WHISPER_MODEL}'...")
    try:
        from faster_whisper import WhisperModel
        _whisper_model_instance = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
        log.info(f"✅ Whisper model '{WHISPER_MODEL}' loaded successfully")
    except Exception as e:
        log.error(f"❌ Failed to load Whisper model: {e}")
        _whisper_model_instance = None
    _whisper_model_initialized = True
    return _whisper_model_instance



# ─── Flask app ────────────────────────────────────────────────────────────────
app = Flask(__name__, static_folder=str(BASE_DIR), static_url_path="")
CORS(app, supports_credentials=True)
app.secret_key = os.getenv("SECRET_KEY", "ai-clinical-assistant-secret-key-change-me")

# ─── Session cookie configuration ────────────────────────────────────────
# The app is accessed over same-origin HTTP (localhost or LAN like
# http://192.168.x.x:5000). The session cookie must remain reachable for
# /api/transcribe's @login_required to see the login session.
app.config["SESSION_COOKIE_NAME"] = "session"
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
# HTTP LAN development (no HTTPS) → cookie must NOT require secure.
app.config["SESSION_COOKIE_SECURE"] = False
# Keep the cookie host-only. Do NOT set SESSION_COOKIE_DOMAIN to localhost
# or a LAN IP; a fixed domain would make the cookie unreachable from other
# hostnames. Leaving it unset keeps it scoped to the exact host that logged in.
app.config["SESSION_COOKIE_PATH"] = "/"
app.config["SESSION_COOKIE_DOMAIN"] = None

# ─── Global Error Handlers (Guarantee valid JSON for all API errors) ──────────
@app.errorhandler(400)
def bad_request_error(e):
    msg = e.description if hasattr(e, "description") else "Bad request."
    log.warning("[HTTP 400] %s", msg)
    return jsonify({"success": False, "error": str(msg), "message": str(msg)}), 400

@app.errorhandler(401)
def unauthorized_error(e):
    msg = e.description if hasattr(e, "description") else "Unauthorized: Please log in."
    log.warning("[HTTP 401] %s", msg)
    return jsonify({"success": False, "error": str(msg), "message": str(msg)}), 401

@app.errorhandler(403)
def forbidden_error(e):
    msg = e.description if hasattr(e, "description") else "Forbidden: Access denied."
    log.warning("[HTTP 403] %s", msg)
    return jsonify({"success": False, "error": str(msg), "message": str(msg)}), 403

@app.errorhandler(404)
def not_found_error(e):
    if request.path.startswith("/api/"):
        log.warning("[HTTP 404] API endpoint not found: %s", request.path)
        return jsonify({"success": False, "error": f"API endpoint not found: {request.path}", "message": f"API endpoint not found: {request.path}"}), 404
    return send_file(str(BASE_DIR / "index.html"))

@app.errorhandler(405)
def method_not_allowed_error(e):
    msg = f"Method {request.method} not allowed for {request.path}."
    log.warning("[HTTP 405] %s", msg)
    return jsonify({"success": False, "error": msg, "message": msg}), 405

@app.errorhandler(500)
def internal_server_error(e):
    log.exception("[HTTP 500] Internal server error on %s: %s", request.path, e)
    return jsonify({"success": False, "error": "Internal server error. Please check server logs.", "message": "Internal server error. Please check server logs."}), 500

@app.errorhandler(Exception)
def handle_uncaught_exception(e):
    log.exception("[UNCAUGHT EXCEPTION] on %s: %s", request.path, e)
    code = e.code if hasattr(e, "code") and isinstance(e.code, int) else 500
    msg = getattr(e, "description", str(e))
    return jsonify({"success": False, "error": str(msg), "message": str(msg)}), code



# ─── Initialize users & audit tables + seed default users ────────────────────
def init_auth_database():
    try:
        initialize_users_database()
        seed_default_users()
        log.info("✅ Users & audit tables initialized (default users seeded if empty)")
    except Exception as e:
        log.error(f"❌ Failed to initialize auth database: {e}")


init_auth_database()


# ─── Auth decorators ─────────────────────────────────────────────────────────
def login_required(f):
    @functools.wraps(f)
    def wrapped(*args, **kwargs):
        user_id = session.get("user_id")
        user = get_user_by_id(user_id) if user_id else None
        # SAFE debug: never log session cookie value, SECRET_KEY, passwords,
        # API keys, or Authorization headers. Only boolean + safe user id.
        log.info("[AUTH DEBUG] login_required: authenticated=%s session user_id=%s",
                 "true" if user else "false", user.get("user_id", "-") if user else "-")
        if not user:
            return jsonify({"error": "unauthorized", "message": "Please log in."}), 401
        if str(user.get("status", "Active")).lower() not in ("active", "enabled", "1"):
            return jsonify({"error": "disabled", "message": "This account has been disabled."}), 403
        return f(*args, **kwargs)
    return wrapped


def role_required(*roles):
    def decorator(f):
        @functools.wraps(f)
        def wrapped(*args, **kwargs):
            user_id = session.get("user_id")
            user = get_user_by_id(user_id) if user_id else None
            if not user:
                return jsonify({"error": "unauthorized", "message": "Please log in."}), 401
            if str(user.get("status", "Active")).lower() not in ("active", "enabled", "1"):
                return jsonify({"error": "disabled", "message": "This account has been disabled."}), 403
            role = str(user.get("role", "")).lower()
            if not any(r.lower() == role for r in roles):
                return jsonify({"error": "forbidden", "message": "You do not have permission to access this resource."}), 403
            return f(*args, **kwargs)
        return wrapped
    return decorator


def _client_ip():
    return request.headers.get("X-Forwarded-For", request.remote_addr or "").split(",")[0].strip()


def _audit(module, action, details="", ip=""):
    user = session.get("user_id", "")
    role = ""
    if user:
        u = get_user_by_id(user)
        if u:
            role = u.get("role", "")
    add_audit_log(module, action, user=user, role=role, details=details, ip_address=ip or _client_ip())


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


# ─── /api/transcribe (Voxtral pipeline) ──────────────────────────────────────
@app.route("/api/transcribe", methods=["POST"])
@login_required
@role_required("Administrator", "Doctor")
def transcribe():
    """Receives audio and processes it using local Voxtral."""

    log.info(
        "[TRANSCRIBE DEBUG] authenticated transcription request received; session user_id=%s",
        session.get("user_id", "-")
    )

    if "audio" not in request.files:
        return jsonify({
            "success": False,
            "error": "No audio file provided in request."
        }), 400

    audio_file = request.files["audio"]
    audio_bytes = audio_file.read()

    filename = audio_file.filename or ""
    content_type = audio_file.content_type or ""
    ext, is_valid, err_msg = detect_audio_extension_and_validate(filename, content_type, audio_bytes)

    if not is_valid:
        log.error(f"Validation error: {err_msg}")
        return jsonify({"success": False, "error": f"Invalid audio data: {err_msg}"}), 400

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

    # ─── REMOVED: aggressive VAD/silencedetect step ────────────────────────────
    # The silencedetect=n=-35dB:d=0.5 filter was classifying real speech pauses
    # as silence and stripping ~80% of a 30-second live mic recording, leaving
    # only 5–6 seconds in the debug vad_filtered.wav.  Voxtral was already
    # receiving the full wav_path anyway, so this step was pure dead code that
    # created misleading debug files.  It has been removed.  The normalised
    # audio (noise-reduced + loudness-normalised) is now passed to Voxtral
    # directly so it benefits from the pre-processing.
    processed_audio_path_for_whisper = normalized_audio_path_for_whisper

    log.info("Running Voxtral on processed (normalised) audio")

    original_size = len(audio_bytes)
    converted_size = wav_path.stat().st_size

    # Calculate and log audio duration for both the uploaded file and converted WAV
    # 16 kHz, mono, 16-bit PCM  →  32 000 bytes per second
    bytes_per_sec_pcm = 16000 * 1 * 2
    wav_header_bytes  = 44
    converted_duration_sec = max(0.0, (converted_size - wav_header_bytes) / bytes_per_sec_pcm)

    log.info("━━━ AUDIO CONVERSION (FFMPEG) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
    log.info(f"  Original File     : {debug_filename}")
    log.info(f"  Original Format   : {content_type}")
    log.info(f"  Original Size     : {original_size} bytes ({original_size / 1024:.1f} KB)")
    log.info(f"  Converted Path    : {wav_path}")
    log.info(f"  Converted Size    : {converted_size} bytes ({converted_size / 1024:.1f} KB)")
    log.info(f"  [Audio] Uploaded recording duration : ~{converted_duration_sec:.1f} seconds")
    log.info(f"  [Audio] Converted WAV duration      : ~{converted_duration_sec:.1f} seconds")
    log.info(f"  Voxtral input     : {processed_audio_path_for_whisper.name}")
    log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

    try:
        voxtral_result, voxtral_error = try_voxtral_extract(
        str(processed_audio_path_for_whisper)
    )

        if voxtral_result is None:
            log.error("Voxtral extraction failed: %s", voxtral_error)
            return jsonify({
                "success": False,
                "error": f"Voxtral processing failed: {voxtral_error}"
            }), 500

        transcript_text = str(
            voxtral_result.get("transcript") or ""
        ).strip()

        if not transcript_text:
            return jsonify({
                "success": False,
                "error": (
                    "Voxtral returned an empty transcript. "
                    "The audio may be silent, too noisy, or contain no speech."
                ),
                "debug": {
                    "file": wav_filename,
                    "size_kb": round(converted_size / 1024, 1),
                    "model": "Voxtral-Mini-3B-2507-Q4_K_M",
                },
            }), 400

        patient_details = voxtral_result.get("patient_details") or {}

        symptoms = voxtral_result.get("symptoms") or ""
        if isinstance(symptoms, list):
            symptoms = ", ".join(str(item) for item in symptoms)

        medicines = voxtral_result.get("medicines") or ""
        if isinstance(medicines, list):
            medicines = ", ".join(str(item) for item in medicines)

        clinical_data = {
            "patient_name": patient_details.get("name"),
            "age": patient_details.get("age"),
            "gender": patient_details.get("gender"),
            "chief_complaint": voxtral_result.get("chief_complaint"),
            "symptoms": symptoms,
            "duration": voxtral_result.get("duration"),
            "medical_history": voxtral_result.get("medical_history"),
            "clinical_summary": voxtral_result.get("clinical_summary"),
            "clinical_impression": voxtral_result.get("clinical_impression"),
            "recommended_medicines": medicines,
            "disclaimer": (
                voxtral_result.get("disclaimer")
                or "This output is AI-generated and should not be considered a medical diagnosis."
            ),
        }

        log.info("━━━ VOXTRAL (LOCAL) RESPONSE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        log.info("  Model      : Voxtral-Mini-3B-2507-Q4_K_M")
        log.info("  Transcript : %r", transcript_text)
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

        resp_payload = {
            "success": True,
            "transcript": transcript_text,

            # Keep this key for existing frontend compatibility.
            # The actual processing is done by Voxtral.
            "sarvam": clinical_data,
            "debug": {
                "file": wav_filename,
                "path": str(wav_path),
                "size_kb": round(converted_size / 1024, 1),
                "model": "Voxtral-Mini-3B-2507-Q4_K_M",
            },
        }

        return jsonify(resp_payload)
    except Exception as e:
        log.exception("Voxtral processing error")
        return jsonify({
            "success": False,
            "error": f"Voxtral processing failed: {str(e)}"
        }), 500


def normalize_analysis_result(data: dict, source_label: str) -> dict:
    if not isinstance(data, dict):
        data = {}
    patient_name = data.get("patientName") or data.get("patient_name")
    age = data.get("age")
    gender = data.get("gender")
    chief_complaint = data.get("chiefComplaint") or data.get("chief_complaint")
    symptoms = data.get("symptoms")
    duration = data.get("duration")
    medical_history = data.get("medicalHistory") or data.get("medical_history")
    clinical_summary = data.get("clinicalSummary") or data.get("clinical_summary")
    clinical_impression = data.get("clinicalImpression") or data.get("clinical_impression")
    recommended_medicines = data.get("recommended_medicines") or data.get("recommendedMedicines")
    disclaimer = data.get("disclaimer")

    return {
        "success": True,
        # camelCase keys
        "patientName": patient_name,
        "age": age,
        "gender": gender,
        "chiefComplaint": chief_complaint,
        "symptoms": symptoms,
        "duration": duration,
        "medicalHistory": medical_history,
        "clinicalSummary": clinical_summary,
        "clinicalImpression": clinical_impression,
        "recommendedMedicines": recommended_medicines,
        "disclaimer": disclaimer,
        # snake_case keys (for broad frontend compatibility)
        "patient_name": patient_name,
        "chief_complaint": chief_complaint,
        "medical_history": medical_history,
        "clinical_summary": clinical_summary,
        "clinical_impression": clinical_impression,
        "recommended_medicines": recommended_medicines,
        "_source": source_label,
    }


# ─── /api/analyze ─────────────────────────────────────────────────────────────
@app.route("/api/analyze", methods=["POST"])
@login_required
@role_required("Administrator", "Doctor")
def analyze():
    try:
        body = request.get_json(silent=True)
        if not body or "transcript" not in body:
            return jsonify({"success": False, "error": "No transcript provided"}), 400

        transcript = (body.get("transcript") or "").strip()
        if not transcript:
            return jsonify({"success": False, "error": "Transcript is empty"}), 400

        log.info("━━━ AI ANALYSIS REQUEST ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        log.info(f"  Length: {len(transcript)} chars")

        if SARVAM_API_KEY:
            sarvam_res = try_sarvam_extract(transcript)
            if sarvam_res:
                log.info(f"  Source : Sarvam AI ({SARVAM_MODEL})")
                log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
                return jsonify(normalize_analysis_result(sarvam_res, f"Sarvam AI ({SARVAM_MODEL})"))

        ollama_result = try_ollama_analysis(transcript)
        if ollama_result:
            log.info(f"  Source : Ollama ({OLLAMA_MODEL})")
            log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
            return jsonify(normalize_analysis_result(ollama_result, f"Ollama ({OLLAMA_MODEL})"))

        log.info("  Source : Rule-based extraction (Ollama/Sarvam not running)")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        result = rule_based_extraction(transcript)
        return jsonify(normalize_analysis_result(result, "rule-based (fallback)"))
    except Exception as e:
        log.exception("Error in /api/analyze")
        return jsonify({"success": False, "error": f"Analysis failed: {str(e)}"}), 500


# ─── /api/analyze_conversation ─────────────────────────────────────────────
@app.route("/api/analyze_conversation", methods=["POST"])
@login_required
@role_required("Administrator", "Doctor")
def analyze_conversation():
    try:
        body = request.get_json(silent=True)
        if not body:
            return jsonify({"success": False, "error": "No JSON body provided"}), 400

        required = ["transcript", "doctorUtterances", "patientUtterances"]
        for k in required:
            if k not in body:
                return jsonify({"success": False, "error": f"Missing field: {k}"}), 400

        transcript = (body.get("transcript") or "").strip()
        doctor_utterances = body.get("doctorUtterances") or []
        patient_utterances = body.get("patientUtterances") or []

        if not transcript:
            return jsonify({"success": False, "error": "Transcript is empty"}), 400

        if not isinstance(doctor_utterances, list) or not isinstance(patient_utterances, list):
            return jsonify({"success": False, "error": "doctorUtterances and patientUtterances must be arrays"}), 400

        doctor_text = " ".join([str(u).strip() for u in doctor_utterances if str(u).strip()])
        patient_text = " ".join([str(u).strip() for u in patient_utterances if str(u).strip()])

        log.info("━━━ AI CONVERSATION ANALYSIS REQUEST ━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        log.info(f"  Transcript length: {len(transcript)} chars")
        log.info(f"  Doctor utterances : {len(doctor_utterances)}")
        log.info(f"  Patient utterances: {len(patient_utterances)}")

        if SARVAM_API_KEY:
            log.info("  Attempting Sarvam AI extraction for conversation...")
            sarvam_res = try_sarvam_extract(transcript)
            if sarvam_res:
                log.info(f"  Source : Sarvam AI ({SARVAM_MODEL})")
                log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
                return jsonify(normalize_analysis_result(sarvam_res, f"Sarvam AI ({SARVAM_MODEL})"))

        ollama_result = try_ollama_conversation_analysis(
            transcript=transcript,
            doctor_text=doctor_text,
            patient_text=patient_text,
        )
        if ollama_result:
            log.info(f"  Source : Ollama ({OLLAMA_MODEL})")
            log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
            return jsonify(normalize_analysis_result(ollama_result, f"Ollama ({OLLAMA_MODEL})"))

        log.info("  Source : Rule-based conversation extraction (Sarvam/Ollama unavailable)")
        log.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
        result = rule_based_conversation_extraction(transcript, doctor_text, patient_text)
        return jsonify(normalize_analysis_result(result, "rule-based conversation (fallback)"))
    except Exception as e:
        log.exception("Error in /api/analyze_conversation")
        return jsonify({"success": False, "error": f"Conversation analysis failed: {str(e)}"}), 500


# ─── Ollama helper ────────────────────────────────────────────────────────────
def try_ollama_analysis(transcript: str) -> dict | None:
    """Calls local Ollama API. Returns None if Ollama is not available."""
    PROMPT = """You are a clinical documentation AI. Extract clinical information from the transcript.
Return ONLY a valid JSON object with keys: patientName, age, gender, chiefComplaint, symptoms, duration, medicalHistory, clinicalSummary, clinicalImpression.
Do not wrap in markdown.

Transcript:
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
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return json.loads(data.get("response", "{}"))
    except Exception:
        log.info("  Ollama analysis unavailable, using fallback")
        return None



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
        with urllib.request.urlopen(req, timeout=3) as resp:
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

        import concurrent.futures
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
            future = executor.submit(
                client.chat.completions,
                model=SARVAM_MODEL or "sarvam-105b",
                messages=[
                    {"role": "system", "content": "You output strict JSON only."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.2,
            )
            resp = future.result(timeout=5.0)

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

def try_voxtral_extract(audio_path):
    """
    Two-step local Voxtral pipeline:

    Step 1:
        Audio -> 60-second chunks -> complete transcript

    Step 2:
        Complete transcript -> clinical information JSON
    """

    try:
        # ============================================================
        # STEP 1: AUDIO -> TRANSCRIPT
        # ============================================================

        # Create temporary directory for audio chunks
        chunk_dir = tempfile.mkdtemp(prefix="voxtral_chunks_")

        chunk_pattern = os.path.join(
            chunk_dir,
            "chunk_%03d.wav"
        )

        # ------------------------------------------------------------
        # Split audio into 60-second chunks
        # ------------------------------------------------------------

        split_command = [
            "ffmpeg",
            "-y",
            "-i",
            audio_path,
            "-f",
            "segment",
            "-segment_time",
            "60",
            "-ar",
            "16000",
            "-ac",
            "1",
            chunk_pattern
        ]

        logging.info(
            "Voxtral Step 1: splitting audio into 60-second chunks..."
        )

        subprocess.run(
            split_command,
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE
        )

        # Get all generated WAV chunks
        chunk_files = sorted(
            os.path.join(chunk_dir, filename)
            for filename in os.listdir(chunk_dir)
            if filename.endswith(".wav")
        )

        logging.info(
            f"Voxtral Step 1: found {len(chunk_files)} audio chunks."
        )

        # ------------------------------------------------------------
        # DEBUG: Show exact chunk file sent to Voxtral
        # ------------------------------------------------------------

        if chunk_files:
            logging.info(
                f"Voxtral chunk file: {chunk_files[0]}"
            )

        if not chunk_files:
            return None, "FFmpeg did not create any audio chunks."

        # Store transcript from every chunk
        all_transcripts = []

        # ------------------------------------------------------------
        # Transcribe each chunk
        # ------------------------------------------------------------

        for index, chunk_file in enumerate(chunk_files, start=1):

            logging.info(
                f"Voxtral Step 1: generating transcript "
                f"for chunk {index}/{len(chunk_files)}..."
            )

            with open(chunk_file, "rb") as f:
                chunk_bytes = f.read()

            chunk_base64 = base64.b64encode(
                chunk_bytes
            ).decode("utf-8")

            transcription_prompt = """
Transcribe all speech in this audio segment.

Return ONLY the spoken doctor-patient conversation as plain text.

Do not summarize.
Do not extract clinical information.
Do not return JSON.
Do not explain anything.
Do not say that you need tools.

Transcribe all speech present in this audio segment.

Preserve the conversation as accurately as possible.
"""

            transcription_payload = {
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "text",
                                "text": transcription_prompt
                            },
                            {
                                "type": "input_audio",
                                "input_audio": {
                                    "data": chunk_base64,
                                    "format": "wav"
                                }
                            }
                        ]
                    }
                ],
                "max_tokens": 2500
            }

            response = requests.post(
                VOXTRAL_API_URL,
                json=transcription_payload,
                timeout=300
            )

            response.raise_for_status()

            result = response.json()

            chunk_transcript = (
                result["choices"][0]["message"]["content"]
            )

            chunk_transcript = chunk_transcript.strip()

            # --------------------------------------------------------
            # Remove markdown fences if Voxtral adds them
            # --------------------------------------------------------

            if chunk_transcript.startswith("```"):
                chunk_transcript = chunk_transcript.strip("`").strip()

            logging.info(
                f"VOXTRAL CHUNK {index} TRANSCRIPT:"
            )
            logging.info(chunk_transcript)

            # --------------------------------------------------------
            # Save non-empty transcript
            # --------------------------------------------------------

            if chunk_transcript:
                all_transcripts.append(chunk_transcript)

            else:
                logging.warning(
                    f"Voxtral returned an empty transcript "
                    f"for chunk {index}."
                )

        # ============================================================
        # COMBINE ALL TRANSCRIPTS
        # ============================================================

        transcript = "\n\n".join(
            all_transcripts
        ).strip()

        logging.info(
            "============================================================"
        )
        logging.info("VOXTRAL COMPLETE TRANSCRIPT:")
        logging.info(transcript)
        logging.info(
            "============================================================"
        )

        if not transcript:
            return None, "Voxtral returned an empty transcript."

        # ============================================================
        # STEP 2: TRANSCRIPT -> CLINICAL INFORMATION
        # ============================================================

        clinical_prompt = f"""
You are a clinical information extraction assistant.

Analyze the complete doctor-patient conversation below.

Extract ONLY information that is explicitly stated in the conversation.

STRICT RULES:

1. NEVER invent, guess, assume, or infer medical information.

2. The PATIENT'S statements have priority.
   A doctor's question is NOT a symptom or medical history unless
   the patient confirms it.

3. CHIEF COMPLAINT:
   - Identify the main reason why the patient came to the doctor today.
   - This can be a health concern, symptom, condition, or request.
   - Example: "I want to get pregnant" -> chief_complaint.
   - Do NOT put this in symptoms unless it is also an actual symptom.

4. SYMPTOMS:
   - Include ONLY physical or clinical symptoms explicitly reported
     by the patient.
   - Examples: fever, headache, cough, pain, nausea.
   - Do NOT include requests, goals, questions, or lifestyle information.

5. DURATION:
   - Include duration ONLY when the conversation explicitly connects
     the duration to a symptom or chief complaint.
   - Example: "I have had headaches for 3 days" -> "3 days".
   - Do NOT infer duration from events such as marriage, pregnancy plans,
     previous visits, or general statements.

6. MEDICAL HISTORY:
   - Include ONLY previously known medical conditions explicitly stated.
   - Do not convert symptoms into medical history.

7. CURRENT MEDICATIONS:
   - Include ONLY medicines the patient explicitly says they are currently
     taking or using.
   - A doctor's recommendation is NOT a current medication.

8. ALLERGIES:
   - Include ONLY allergies explicitly confirmed by the patient.
   - If the patient denies allergies or the information is unclear,
     return [].

9. FAMILY HISTORY:
   - Include only medically relevant family history explicitly stated.
   - Do not include general family circumstances.

10. CLINICAL IMPRESSION:
   - Include only a diagnosis or clinical impression explicitly established
     by the doctor.
   - Do NOT diagnose the patient yourself.
   - If no clear diagnosis or impression is stated, return null.

11. MEDICINES:
   - Include medicines explicitly prescribed or recommended by the doctor.
   - Do not treat medicines mentioned only as current medication as
     recommendations unless the doctor recommends them.

12. CLINICAL SUMMARY:
   - Summarize only confirmed information from the conversation.
   - Do not add diagnoses or assumptions.

13. If information is unavailable, use null or [].

14. Return ONLY valid JSON.
   Do NOT return markdown.
   Do NOT use ```json.
   Do NOT add explanations before or after the JSON.

Use EXACTLY this structure:

{{
    "patient_details": {{
        "name": null,
        "age": null,
        "gender": null
    }},
    "chief_complaint": null,
    "symptoms": [],
    "duration": null,
    "medical_history": [],
    "current_medications": [],
    "allergies": [],
    "family_history": [],
    "clinical_summary": null,
    "clinical_impression": null,
    "medicines": [],
    "disclaimer": "This output is AI-generated and should not be considered a medical diagnosis."
}}

Doctor-patient conversation:

{transcript}
"""

        clinical_payload = {
            "messages": [
                {
                    "role": "user",
                    "content": clinical_prompt
                }
            ],
            "max_tokens": 2000
        }

        logging.info(
            "Voxtral Step 2: extracting clinical information..."
        )

        response = requests.post(
            VOXTRAL_API_URL,
            json=clinical_payload,
            timeout=300
        )

        response.raise_for_status()

        result = response.json()

        clinical_output = (
            result["choices"][0]["message"]["content"]
        )

        clinical_output = clinical_output.strip()

        logging.info(
            "VOXTRAL CLINICAL RAW OUTPUT:"
        )
        logging.info(clinical_output)

        # ============================================================
        # CLEAN MARKDOWN CODE FENCES
        # ============================================================

        if clinical_output.startswith("```json"):
            clinical_output = clinical_output[7:]

        if clinical_output.startswith("```"):
            clinical_output = clinical_output[3:]

        if clinical_output.endswith("```"):
            clinical_output = clinical_output[:-3]

        clinical_output = clinical_output.strip()

        # ============================================================
        # FIND JSON OBJECT
        # ============================================================

        json_start = clinical_output.find("{")
        json_end = clinical_output.rfind("}")

        if json_start == -1 or json_end == -1:
            raise ValueError(
                f"Voxtral did not return valid JSON. "
                f"Raw output: {clinical_output[:500]}"
            )

        clinical_output = clinical_output[
            json_start:json_end + 1
        ]

        logging.info(
            "VOXTRAL CLEANED JSON:"
        )
        logging.info(clinical_output)

        # ============================================================
        # JSON -> PYTHON DICTIONARY
        # ============================================================

        clinical_data = json.loads(
            clinical_output
        )

        # Add complete transcript
        clinical_data["transcript"] = transcript

        logging.info(
            "Voxtral Step 2 completed successfully."
        )

        return clinical_data, None

    except Exception as e:

        logging.exception(
            "Voxtral two-step processing failed"
        )

        return None, str(e)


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
            "whisper_loaded": _whisper_model_instance is not None,
            "whisper_model": WHISPER_MODEL,
            "ollama_available": ollama_available,
            "ollama_model": OLLAMA_MODEL if ollama_available else None,
            "analysis_mode": "ollama" if ollama_available else "rule-based",
        }
    )


# ─── /api/medication_recommendations (unchanged) ────────────────────────────
@app.route("/api/medication_recommendations", methods=["POST"])
@login_required
@role_required("Administrator", "Doctor")
def medication_recommendations():
    try:
        body = request.get_json(silent=True) or {}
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
                    "success": True,
                    "uncertain": True,
                    "disclaimer": mandatory_disclaimer,
                    "note": "Please consult a healthcare professional.",
                    "recommendations": [],
                    "_source": "missing inputs",
                }
            )

        recs = []
        combined_text = (symptoms + " " + clinical_summary + " " + medical_history).lower()
        if "fever" in combined_text or "pain" in combined_text or "headache" in combined_text:
            recs.append({"medicineName": "Paracetamol (Acetaminophen)", "purpose": "For fever and mild aches/pain."})
        if "cough" in combined_text or "cold" in combined_text or "throat" in combined_text:
            recs.append({"medicineName": "Dextromethorphan / Antihistamine", "purpose": "Symptomatic cough & throat relief."})

        return jsonify(
            {
                "success": True,
                "uncertain": False if recs else True,
                "disclaimer": mandatory_disclaimer,
                "note": None if recs else "Please consult a healthcare professional.",
                "recommendations": recs,
                "_source": "rule-based conservative fallback",
            }
        )
    except Exception as e:
        log.exception("Error in /api/medication_recommendations")
        return jsonify({"success": False, "error": f"Medication recommendation failed: {str(e)}"}), 500



# ─── /api/debug/audio ─────────────────────────────────────────────────────────
@app.route("/api/debug/audio")
@login_required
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
@login_required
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
@login_required
def get_consultations_api():
    """Return all consultations from SQLite as a JSON array (Task 8)."""
    try:
        initialize_database()
        rows = get_all_consultations()

        # Role-based access: a Doctor may only read consultations they authored.
        # Administrators and Receptionists retain full read access (the
        # Receptionist sees the history required by the booking workflow).
        auth_user = get_user_by_id(session.get("user_id"))
        if auth_user and str(auth_user.get("role", "")).lower() == "doctor":
            uid = str(auth_user.get("user_id") or "").strip()
            rows = [r for r in (rows or []) if str(r.get("created_by_user_id") or "").strip() == uid]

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
                "doctor_role": r.get("doctor_role"),
                "specialization": r.get("specialization"),
                "created_by_user_id": r.get("created_by_user_id"),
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
@login_required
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

            # Role-based access: a Doctor may only read consultations they authored.
            auth_user = get_user_by_id(session.get("user_id"))
            if auth_user and str(auth_user.get("role", "")).lower() == "doctor":
                uid = str(auth_user.get("user_id") or "").strip()
                owner = str(consultation.get("created_by_user_id") or "").strip()
                if owner != uid:
                    return jsonify({"error": "forbidden",
                                    "message": "You do not have permission to access this consultation."}), 403

# Return complete record using exact DB column names (snake_case)
            return jsonify({
                "consultation_id": consultation.get("consultation_id"),
                "patient_id": consultation.get("patient_id"),
                "patient_name": consultation.get("patient_name"),
                "age": consultation.get("age"),
                "gender": consultation.get("gender"),
"phone": consultation.get("phone"),
                "doctor_name": consultation.get("doctor_name"),
                "doctor_role": consultation.get("doctor_role"),
                "specialization": consultation.get("specialization"),
                "created_by_user_id": consultation.get("created_by_user_id"),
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
@login_required
def delete_consultation_by_id_api(consultation_id: str):
    """Delete a consultation by consultation_id."""
    try:
        initialize_database()

        # Pre-check to support exact 404 semantics (if it doesn't exist)
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT created_by_user_id FROM consultations WHERE consultation_id = ?
                """,
                (consultation_id,),
            )
            row = cur.fetchone()
        finally:
            conn.close()

        log.info(f"[Delete] Request for consultation_id={consultation_id}")
        if not row:
            return jsonify({"success": False, "error": "not_found"}), 404

        # Role-based access: a Doctor may only delete consultations they authored.
        auth_user = get_user_by_id(session.get("user_id"))
        if auth_user and str(auth_user.get("role", "")).lower() == "doctor":
            uid = str(auth_user.get("user_id") or "").strip()
            owner = str(dict(row).get("created_by_user_id") or "").strip()
            if owner != uid:
                return jsonify({"success": False, "error": "forbidden",
                                "message": "You do not have permission to delete this consultation."}), 403

        # Required by task: use existing delete_consultation() from database.py
        delete_consultation(consultation_id)

        return jsonify({"success": True}), 200
    except Exception as e:
        log.exception("[Delete] Failed")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/patients", methods=["GET"])
@login_required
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
@login_required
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
@login_required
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
@login_required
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
@login_required
@role_required("Administrator", "Doctor")
def post_consultations_api():
    body = request.get_json(silent=True) or {}

    required_fields = [
        "consultation_id",
        "patient_name",
        "age",
        "gender",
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

        # ── Authenticated user is the SINGLE SOURCE OF TRUTH for doctor
        # identity (name / role / specialization / user id) on the medical
        # record. Settings.doctorName / department are only UI preferences and
        # must NEVER override the logged-in doctor. The server derives the
        # doctor identity from the session user, so a client cannot forge it.
        auth_user = get_user_by_id(session.get("user_id"))
        if not auth_user:
            return jsonify({"success": False, "error": "unauthorized"}), 401

        auth_doctor_name = (auth_user.get("full_name") or "").strip()
        auth_doctor_role = (auth_user.get("role") or "").strip()
        auth_specialization = (auth_user.get("specialization") or "").strip()
        auth_user_id = auth_user.get("user_id") or ""

        # Safe fallback: never fabricate a doctor identity from Settings. If the
        # authenticated user is missing required identity fields, use an explicit
        # marker + log a diagnostic rather than silently substituting Settings.
        if not auth_doctor_name:
            log.warning("[Doctor Identity] Authenticated user %s has no full_name; "
                        "using explicit 'Authenticated doctor unavailable'.", auth_user_id)
            auth_doctor_name = "Authenticated doctor unavailable"

        # Department on the medical record maps to the authenticated doctor's
        # specialization, not the Settings department field.
        department = auth_specialization

        create_consultation(
            consultation_id=body.get("consultation_id"),
            patient_id=body.get("patient_id") or None,
            patient_name=body.get("patient_name"),
            age=body.get("age"),
            gender=body.get("gender"),
            phone=body.get("phone") or None,
            doctor_name=auth_doctor_name,
            hospital_name=body.get("hospital_name"),
            department=department,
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
            created_by_user_id=auth_user_id,
            doctor_role=auth_doctor_role,
            specialization=auth_specialization,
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
@login_required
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


# ══════════════════════════════════════════════════════════════════════════
# AUTHENTICATION & USER MANAGEMENT API
# ══════════════════════════════════════════════════════════════════════════

def _safe_user(user):
    """Return a user dict WITHOUT password_hash."""
    if not user:
        return None
    return {
        "user_id": user.get("user_id"),
        "full_name": user.get("full_name"),
        "email": user.get("email"),
        "role": user.get("role"),
        "specialization": user.get("specialization"),
        "phone": user.get("phone"),
        "status": user.get("status"),
        "created_at": user.get("created_at"),
        "updated_at": user.get("updated_at"),
        "last_login": user.get("last_login"),
    }


@app.route("/api/auth/register", methods=["POST"])
def auth_register():
    """Public self-service registration for the landing page 'Create Account'."""
    body = request.get_json(silent=True) or {}
    full_name = (body.get("full_name") or "").strip()
    email = (body.get("email") or "").strip()
    phone = (body.get("phone") or "").strip()
    password = body.get("password") or ""
    confirm_password = body.get("confirm_password") if body.get("confirm_password") is not None else password
    role = (body.get("role") or "").strip()
    specialization = (body.get("specialization") or "").strip()

    # ── Validation ─────────────────────────────────────────────
    if not full_name:
        return jsonify({"success": False, "error": "Full name is required."}), 400
    if not email or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
        return jsonify({"success": False, "error": "Please enter a valid email address."}), 400
    if not password:
        return jsonify({"success": False, "error": "Password is required."}), 400
    if role not in ("Doctor", "Receptionist", "Administrator"):
        return jsonify({"success": False, "error": "Role must be Doctor, Receptionist, or Administrator."}), 400
    if role == "Doctor" and not specialization:
        return jsonify({"success": False, "error": "Specialization is required for doctors."}), 400

    # Strong password rules: min 8 chars, 1 uppercase, 1 lowercase, 1 number, 1 special
    if len(password) < 8:
        return jsonify({"success": False, "error": "Password must be at least 8 characters."}), 400
    if not re.search(r"[A-Z]", password):
        return jsonify({"success": False, "error": "Password must include at least one uppercase letter."}), 400
    if not re.search(r"[a-z]", password):
        return jsonify({"success": False, "error": "Password must include at least one lowercase letter."}), 400
    if not re.search(r"\d", password):
        return jsonify({"success": False, "error": "Password must include at least one number."}), 400
    if not re.search(r"[^A-Za-z0-9]", password):
        return jsonify({"success": False, "error": "Password must include at least one special character."}), 400
    if password != confirm_password:
        return jsonify({"success": False, "error": "Passwords do not match."}), 400

    # ── Email uniqueness ───────────────────────────────────────
    if get_user_by_email(email):
        return jsonify({"success": False, "error": "A user with this email already exists."}), 400

    # ── Create user ────────────────────────────────────────────
    try:
        user = create_user(full_name, email, password, role, specialization, phone)
    except Exception as e:
        log.exception("[Register] Failed to create user")
        return jsonify({"success": False, "error": "Could not create account. Please try again."}), 500

    add_audit_log(
        "Authentication",
        "User Registered",
        user=user.get("user_id"),
        role=role,
        details="Self-registration for " + email + " (" + role + ")",
        ip_address=_client_ip(),
    )

    return jsonify({
        "success": True,
        "message": "Account created successfully.",
        "user": _safe_user(user),
    }), 201


@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    body = request.get_json(silent=True) or {}
    email = (body.get("email") or "").strip()
    password = body.get("password") or ""
    remember = bool(body.get("remember"))

    if not email or not password:
        return jsonify({"success": False, "error": "Email and password are required."}), 400

    user = get_user_by_email(email)
    if not user:
        return jsonify({"success": False, "error": "Invalid email or password."}), 401

    if str(user.get("status", "Active")).lower() not in ("active", "enabled", "1"):
        return jsonify({"success": False, "error": "This account has been disabled. Contact the administrator."}), 403

    stored_hash = user.get("password_hash") or ""
    if not check_password_hash(stored_hash, password):
        return jsonify({"success": False, "error": "Invalid email or password."}), 401

    session.clear()
    session["user_id"] = user.get("user_id")
    session["full_name"] = user.get("full_name")
    session["role"] = user.get("role")
    session["specialization"] = user.get("specialization")
    session["login_time"] = datetime.datetime.now().isoformat()
    session.permanent = bool(remember)
    if remember:
        app.permanent_session_lifetime = datetime.timedelta(days=30)
    else:
        app.permanent_session_lifetime = datetime.timedelta(hours=8)

    update_last_login(user.get("user_id"))
    add_audit_log("Authentication", "User Login", user=user.get("user_id"), role=user.get("role"),
                  details="Login for " + user.get("email", ""), ip_address=_client_ip())

    # SAFE debug (never log session cookie, SECRET_KEY, passwords, or API keys)
    log.info("[AUTH DEBUG] login successful: true | session user_id=%s | session email=%s | session cookie configured: true",
             user.get("user_id", "-"), user.get("email", "-"))

    return jsonify({"success": True, "user": _safe_user(user), "message": "Login successful."}), 200


@app.route("/api/auth/logout", methods=["POST"])
@login_required
def auth_logout():
    user_id = session.get("user_id")
    user = get_user_by_id(user_id) if user_id else None
    email = (user or {}).get("email", "")
    add_audit_log("Authentication", "Logout", user=user_id, role=(user or {}).get("role", ""),
                  details="Logout for " + email, ip_address=_client_ip())
    session.clear()
    return jsonify({"success": True, "message": "Logged out successfully."}), 200


@app.route("/api/auth/me", methods=["GET"])
@login_required
def auth_me():
    user = get_user_by_id(session.get("user_id"))
    if not user:
        session.clear()
        return jsonify({"error": "unauthorized", "message": "Please log in."}), 401
    return jsonify({"user": _safe_user(user), "login_time": session.get("login_time")}), 200


@app.route("/api/auth/forgot-password", methods=["POST"])
def auth_forgot_password():
    body = request.get_json(silent=True) or {}
    email = (body.get("email") or "").strip()
    new_password = body.get("new_password") or ""
    confirm_password = body.get("confirm_password") or ""

    if not email:
        return jsonify({"success": False, "error": "Email is required."}), 400
    if not new_password:
        return jsonify({"success": False, "error": "New password is required."}), 400
    if len(new_password) < 6:
        return jsonify({"success": False, "error": "Password must be at least 6 characters."}), 400
    if new_password != confirm_password:
        return jsonify({"success": False, "error": "Passwords do not match."}), 400

    user = get_user_by_email(email)
    if not user:
        return jsonify({"success": False, "error": "No account exists with this email address."}), 404

    reset_user_password(user.get("user_id"), new_password)
    add_audit_log("Authentication", "Password Changed (Forgot)", user=user.get("user_id"), role=user.get("role", ""),
                  details="Password reset for " + email, ip_address=_client_ip())
    return jsonify({"success": True, "message": "Password reset successfully. Please log in."}), 200


@app.route("/api/auth/change-password", methods=["POST"])
@login_required
def auth_change_password():
    body = request.get_json(silent=True) or {}
    current_password = body.get("current_password") or ""
    new_password = body.get("new_password") or ""
    confirm_password = body.get("confirm_password") or ""

    if not current_password:
        return jsonify({"success": False, "error": "Current password is required."}), 400
    if not new_password:
        return jsonify({"success": False, "error": "New password is required."}), 400
    if len(new_password) < 6:
        return jsonify({"success": False, "error": "Password must be at least 6 characters."}), 400
    if new_password != confirm_password:
        return jsonify({"success": False, "error": "Passwords do not match."}), 400

    user = get_user_by_id(session.get("user_id"))
    if not user:
        return jsonify({"success": False, "error": "User not found."}), 404
    if not check_password_hash(user.get("password_hash") or "", current_password):
        return jsonify({"success": False, "error": "Current password is incorrect."}), 400

    change_password(user.get("user_id"), new_password)
    add_audit_log("Authentication", "Password Changed", user=user.get("user_id"), role=user.get("role", ""),
                  details="User " + user.get("email", "") + " changed password", ip_address=_client_ip())
    return jsonify({"success": True, "message": "Password changed successfully."}), 200


# ─── User Management (Admin only) ─────────────────────────────────────────
@app.route("/api/users", methods=["GET"])
@role_required("Administrator")
def api_get_users():
    users = get_all_users()
    return jsonify([_safe_user(u) for u in (users or [])]), 200


@app.route("/api/users", methods=["POST"])
@role_required("Administrator")
def api_create_user():
    body = request.get_json(silent=True) or {}
    full_name = (body.get("full_name") or "").strip()
    email = (body.get("email") or "").strip()
    password = body.get("password") or ""
    role = (body.get("role") or "").strip()
    specialization = (body.get("specialization") or "").strip()
    phone = (body.get("phone") or "").strip()

    if not full_name or not email or not password or not role:
        return jsonify({"success": False, "error": "Full name, email, password and role are required."}), 400
    if len(password) < 6:
        return jsonify({"success": False, "error": "Password must be at least 6 characters."}), 400
    if get_user_by_email(email):
        return jsonify({"success": False, "error": "A user with this email already exists."}), 400

    user = create_user(full_name, email, password, role, specialization, phone)
    add_audit_log("User Management", "User Added", user=session.get("user_id"), role="Administrator",
                  details="Added user " + email + " (" + role + ")", ip_address=_client_ip())
    return jsonify({"success": True, "user": _safe_user(user), "message": "User added successfully."}), 200


@app.route("/api/users/<user_id>", methods=["PUT"])
@role_required("Administrator")
def api_update_user(user_id):
    body = request.get_json(silent=True) or {}
    existing = get_user_by_id(user_id)
    if not existing:
        return jsonify({"success": False, "error": "User not found."}), 404

    updated = update_user(
        user_id,
        full_name=body.get("full_name") if body.get("full_name") is not None else None,
        email=body.get("email") if body.get("email") is not None else None,
        role=body.get("role") if body.get("role") is not None else None,
        specialization=body.get("specialization") if body.get("specialization") is not None else None,
        phone=body.get("phone") if body.get("phone") is not None else None,
        status=body.get("status") if body.get("status") is not None else None,
    )
    add_audit_log("User Management", "User Updated", user=session.get("user_id"), role="Administrator",
                  details="Updated user " + existing.get("email", ""), ip_address=_client_ip())
    return jsonify({"success": True, "user": _safe_user(updated), "message": "User updated successfully."}), 200


@app.route("/api/users/<user_id>/status", methods=["POST"])
@role_required("Administrator")
def api_user_status(user_id):
    body = request.get_json(silent=True) or {}
    status = (body.get("status") or "").strip()
    if status not in ("Active", "Disabled"):
        return jsonify({"success": False, "error": "Status must be Active or Disabled."}), 400
    existing = get_user_by_id(user_id)
    if not existing:
        return jsonify({"success": False, "error": "User not found."}), 404
    if user_id == session.get("user_id"):
        return jsonify({"success": False, "error": "You cannot disable your own account."}), 400

    updated = set_user_status(user_id, status)
    add_audit_log("User Management", "User Disabled" if status == "Disabled" else "User Enabled",
                  user=session.get("user_id"), role="Administrator",
                  details="Set " + existing.get("email", "") + " to " + status, ip_address=_client_ip())
    return jsonify({"success": True, "user": _safe_user(updated), "message": "User " + status.lower() + "."}), 200


@app.route("/api/users/<user_id>/reset-password", methods=["POST"])
@role_required("Administrator")
def api_user_reset_password(user_id):
    body = request.get_json(silent=True) or {}
    new_password = body.get("new_password") or ""
    if not new_password:
        return jsonify({"success": False, "error": "New password is required."}), 400
    if len(new_password) < 6:
        return jsonify({"success": False, "error": "Password must be at least 6 characters."}), 400
    existing = get_user_by_id(user_id)
    if not existing:
        return jsonify({"success": False, "error": "User not found."}), 404

    reset_user_password(user_id, new_password)
    add_audit_log("User Management", "Password Changed", user=session.get("user_id"), role="Administrator",
                  details="Admin reset password for " + existing.get("email", ""), ip_address=_client_ip())
    return jsonify({"success": True, "message": "Password reset successfully."}), 200


@app.route("/api/users/<user_id>", methods=["DELETE"])
@role_required("Administrator")
def api_delete_user(user_id):
    existing = get_user_by_id(user_id)
    if not existing:
        return jsonify({"success": False, "error": "User not found."}), 404
    if user_id == session.get("user_id"):
        return jsonify({"success": False, "error": "You cannot delete your own account."}), 400

    delete_user(user_id)
    add_audit_log("User Management", "User Deleted", user=session.get("user_id"), role="Administrator",
                  details="Deleted user " + existing.get("email", ""), ip_address=_client_ip())
    return jsonify({"success": True, "message": "User deleted successfully."}), 200


# ─── Audit Log (Admin only) ────────────────────────────────────────────────
@app.route("/api/audit-logs", methods=["GET"])
@role_required("Administrator")
def api_audit_logs():
    limit = request.args.get("limit", 200)
    try:
        limit = int(limit)
    except Exception:
        limit = 200
    return jsonify(get_audit_logs(limit=limit)), 200


if __name__ == "__main__":
    print("=" * 60)
    print("  AI Clinical Assistant — Local Backend")
    print(f"  Whisper Model : {WHISPER_MODEL} (runs on CPU, no GPU needed)")
    print(f"  Ollama URL    : {OLLAMA_URL} (optional, for better AI analysis)")
    print(f"  Debug audio   : {DEBUG_AUDIO_DIR}")
    print(f"  Server URL    : http://localhost:{PORT}")
    print(f"{'='*60}\n")
    app.run(host="0.0.0.0", port=PORT, debug=False)

