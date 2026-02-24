"""
translation.py — Groq-powered translation and language configuration.

LANGUAGE_MAP maps a language id to its Kokoro voice, lang_code, and display label.
translate_text() calls the Groq LLM to translate text into the requested language.
"""

import groq
from config import GROQ_API_KEY, GROQ_MODEL, MAX_TOKENS

# ---------------------------------------------------------------------------
# Language map — id → { voice, lang_code, label }
#
# voice:     Kokoro voice name (first letter determines the lang_code)
# lang_code: KPipeline constructor argument
# label:     Human-readable name shown in the UI dropdown
# ---------------------------------------------------------------------------
LANGUAGE_MAP: dict[str, dict] = {
    "english_us": {"voice": "af_heart",   "lang_code": "a", "label": "English (US)"},
    "english_gb": {"voice": "bf_emma",    "lang_code": "b", "label": "English (GB)"},
    "french":     {"voice": "ff_siwis",   "lang_code": "f", "label": "French"},
    "hindi":      {"voice": "hf_alpha",   "lang_code": "h", "label": "Hindi"},
    "spanish":    {"voice": "ef_dora",    "lang_code": "e", "label": "Spanish"},
    "japanese":   {"voice": "jf_alpha",   "lang_code": "j", "label": "Japanese"},
    "korean":     {"voice": "kf_alpha",   "lang_code": "k", "label": "Korean"},
    "portuguese": {"voice": "pf_dora",    "lang_code": "p", "label": "Portuguese"},
    "chinese":    {"voice": "zf_xiaobei", "lang_code": "z", "label": "Chinese (Mandarin)"},
}

# Ordered list for the frontend dropdown
SUPPORTED_LANGUAGES: list[dict] = [
    {"id": lang_id, "label": info["label"]}
    for lang_id, info in LANGUAGE_MAP.items()
]

# Groq client — initialised once at import time
_client = groq.Groq(api_key=GROQ_API_KEY)


def translate_text(text: str, target_lang_id: str) -> str:
    """
    Translate text into the target language using Groq LLM.

    Args:
        text:           Source text to translate (any language).
        target_lang_id: Key from LANGUAGE_MAP (e.g. 'french', 'hindi').

    Returns:
        Translated text string.

    Raises:
        ValueError:  Unknown target_lang_id.
        groq.APIError: Groq API failure.
    """
    lang_info = LANGUAGE_MAP.get(target_lang_id)
    if not lang_info:
        raise ValueError(f"Unsupported target language: '{target_lang_id}'")

    target_label = lang_info["label"]

    response = _client.chat.completions.create(
        model=GROQ_MODEL,
        max_tokens=MAX_TOKENS,
        temperature=0.1,   # Low temperature → deterministic, faithful translation
        messages=[
            {
                "role": "system",
                "content": (
                    f"You are a professional translator. "
                    f"Translate the user's text into {target_label}. "
                    "Return ONLY the translated text — no explanations, "
                    "no notes, no original text, no quotation marks."
                ),
            },
            {"role": "user", "content": text},
        ],
    )

    return response.choices[0].message.content.strip()
