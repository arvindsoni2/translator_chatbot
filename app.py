"""
app.py — Flask server for the Translator Voice Assistant.

Routes:
  GET  /                → Serve index.html
  GET  /health          → Model load status + list of supported languages
  POST /api/transcribe  → Audio blob → transcript (Whisper STT, auto-detects language)
  POST /api/translate   → { text, target_lang } → { translated_text, audio_b64, target_label }
"""

import subprocess
import sys
import traceback

from flask import Flask, jsonify, render_template, request

import audio_utils
import models
from config import FLASK_DEBUG, FLASK_PORT, FLASK_SECRET_KEY, TTS_SAMPLE_RATE
from models import load_all_models
from translation import LANGUAGE_MAP, SUPPORTED_LANGUAGES, translate_text

app = Flask(__name__)
app.secret_key = FLASK_SECRET_KEY
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB upload limit


# ---------------------------------------------------------------------------
# Pages
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    return jsonify({
        "status": "ok",
        "models_loaded": models.models_loaded,
        "device": models.DEVICE,
        "supported_languages": SUPPORTED_LANGUAGES,
    })


# ---------------------------------------------------------------------------
# STT endpoint — audio blob → transcript
# ---------------------------------------------------------------------------

@app.route("/api/transcribe", methods=["POST"])
def transcribe():
    if "audio" not in request.files:
        return jsonify({"error": "No audio file in request", "transcript": ""}), 400

    audio_file  = request.files["audio"]
    audio_bytes = audio_file.read()

    if not audio_bytes:
        return jsonify({"error": "Empty audio file", "transcript": ""}), 400

    if not models.models_loaded:
        return jsonify({"error": "Models still loading, please wait", "transcript": ""}), 503

    try:
        content_type = audio_file.content_type or ""
        float32_audio = audio_utils.webm_to_wav_numpy(audio_bytes, content_type)

        # Auto-detect source language — no language= in generate_kwargs
        result = models.whisper_pipe(
            {"array": float32_audio, "sampling_rate": 16000},
            generate_kwargs={"task": "transcribe"},
        )
        transcript = result["text"].strip()

    except RuntimeError as e:
        return jsonify({"error": str(e), "transcript": ""}), 500
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": f"Transcription failed: {e}", "transcript": ""}), 500

    return jsonify({"transcript": transcript})


# ---------------------------------------------------------------------------
# Translation endpoint — text + target lang → translated text + TTS audio
# ---------------------------------------------------------------------------

@app.route("/api/translate", methods=["POST"])
def translate():
    data = request.get_json(silent=True)
    if not data:
        return jsonify({"error": "Invalid or missing JSON body"}), 400

    text           = (data.get("text") or "").strip()
    target_lang_id = (data.get("target_lang") or "").strip()

    if not text:
        return jsonify({"error": "No text provided"}), 400
    if not target_lang_id or target_lang_id not in LANGUAGE_MAP:
        return jsonify({"error": f"Invalid or missing target_lang: '{target_lang_id}'"}), 400

    if not models.models_loaded:
        return jsonify({"error": "Models still loading, please wait"}), 503

    try:
        translated_text = translate_text(text, target_lang_id)
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": f"Translation failed: {e}"}), 502

    lang_info = LANGUAGE_MAP[target_lang_id]

    # TTS synthesis — graceful fallback to text-only if synthesis fails
    audio_b64 = None
    tts_error = None
    try:
        audio_array = audio_utils.synthesize_long_text(
            translated_text,
            voice=lang_info["voice"],
            lang_code=lang_info["lang_code"],
        )
        audio_b64 = audio_utils.numpy_to_wav_b64(audio_array, sample_rate=TTS_SAMPLE_RATE)
    except Exception as e:
        tts_error = str(e)
        print(f"[app] TTS failed (text-only fallback): {tts_error}")

    response_body = {
        "translated_text": translated_text,
        "audio_b64":       audio_b64,
        "target_lang":     target_lang_id,
        "target_label":    lang_info["label"],
    }
    if tts_error:
        response_body["tts_error"] = tts_error

    return jsonify(response_body)


# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------

def _check_ffmpeg():
    """Warn early if ffmpeg is missing (pydub will fail silently later)."""
    try:
        result = subprocess.run(
            ["ffmpeg", "-version"],
            capture_output=True,
            timeout=5,
        )
        if result.returncode != 0:
            raise FileNotFoundError
        print("[startup] ffmpeg found.")
    except (FileNotFoundError, subprocess.TimeoutExpired):
        print(
            "\n[startup] WARNING: ffmpeg not found on PATH!\n"
            "  Speech transcription will fail.\n"
            "  Install with:  sudo apt install ffmpeg\n",
            file=sys.stderr,
        )


if __name__ == "__main__":
    _check_ffmpeg()
    print("[startup] Loading HuggingFace models (this may take 1–2 minutes)...")
    load_all_models()
    print(f"[startup] Starting Flask on http://0.0.0.0:{FLASK_PORT}")
    app.run(host="0.0.0.0", port=FLASK_PORT, debug=FLASK_DEBUG)
