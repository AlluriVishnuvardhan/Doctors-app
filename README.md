# AI Clinical Assistant — Sarvam Integration

This project uses:
- **Whisper (local)** for audio transcription
- **Ollama / rule-based extraction (local)** as the fallback clinical extraction
- **Sarvam (optional)** for clinical extraction after Whisper completes

## What to configure

Sarvam integration is **optional**. If you don’t set Sarvam variables, the app continues to work exactly as before.

### 1) Environment variables
Create a `.env` file in the project root (same folder as `server.py`) with:

```env
# Sarvam API endpoint (env-driven; update later based on official docs)
# Example (OpenAI-like): https://YOUR_SARVAM_HOST/v1/chat/completions
SARVAM_API_URL=https://YOUR_SARVAM_HOST/v1/chat/completions

# Sarvam API key
SARVAM_API_KEY=YOUR_SARVAM_API_KEY

# Optional: Sarvam model name
SARVAM_MODEL=YOUR_MODEL_NAME

# Optional: request timeout (seconds)
SARVAM_TIMEOUT_SECONDS=60
```

### 2) How the flow works
1. `/api/transcribe` runs Whisper and returns `{ transcript, debug, sarvam? }` (best-effort)
2. If Sarvam succeeds, the frontend populates:
   - Chief Complaint
   - Symptoms
   - Duration
   - Medical History
   - Clinical Impression
   - Clinical Plan
   - Medicine Recommendations
3. If Sarvam fails (missing key/invalid URL/API error), the frontend falls back to:
   - `/api/analyze_conversation` (Ollama first, then rule-based extraction)
4. Medication recommendations card (`/api/medication_recommendations`) still runs as before.

## Notes
- **Do not remove/modify** the Whisper transcription pipeline.
- Audio recording + upload remain unchanged.
- Sarvam is called only after Whisper finishes.

