"""
models.py — HuggingFace model loading.

Whisper STT is loaded once at startup via load_all_models().
Kokoro TTS pipelines are loaded lazily per language via get_kokoro_pipeline()
and cached in kokoro_pipelines to avoid re-initialising on every request.
"""

import torch
from transformers import pipeline
from kokoro import KPipeline

# Module-level globals
whisper_pipe     = None
kokoro_pipelines = {}   # lang_code (str) → KPipeline — lazy-loaded on first use
DEVICE           = None
models_loaded    = False


def load_all_models():
    global whisper_pipe, DEVICE, models_loaded

    DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"[models] Using device: {DEVICE}")

    # ------------------------------------------------------------------
    # Whisper STT (openai/whisper-small — 244MB, multilingual)
    # No language= is forced → Whisper auto-detects the source language.
    # ------------------------------------------------------------------
    print("[models] Loading Whisper STT (openai/whisper-small)...")
    whisper_pipe = pipeline(
        task="automatic-speech-recognition",
        model="openai/whisper-small",
        device=0 if DEVICE == "cuda" else -1,
        chunk_length_s=30,       # Handle recordings longer than 30s
        return_timestamps=True,  # Required for chunked inference
    )
    print("[models] Whisper STT loaded.")

    models_loaded = True
    print("[models] All models ready. Kokoro TTS pipelines will load on first use.")


def get_kokoro_pipeline(lang_code: str) -> KPipeline:
    """
    Return a cached KPipeline for the given Kokoro lang_code.
    Initialises and caches the pipeline on first use for each language.

    lang_code values:
      'a' = American English   'b' = British English
      'f' = French             'h' = Hindi
      'e' = Spanish            'j' = Japanese
      'k' = Korean             'p' = Portuguese
      'z' = Chinese (Mandarin)
    """
    if lang_code not in kokoro_pipelines:
        print(f"[models] Loading Kokoro TTS pipeline for lang_code='{lang_code}'...")
        kokoro_pipelines[lang_code] = KPipeline(lang_code=lang_code)
        print(f"[models] Kokoro TTS pipeline '{lang_code}' ready.")
    return kokoro_pipelines[lang_code]
