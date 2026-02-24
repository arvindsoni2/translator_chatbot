# Translator Voice Assistant

A voice + text translation assistant built with Flask, Whisper STT, Groq LLM, and Kokoro TTS. Speak or type in any language and hear the translation spoken back in the target language you choose.

## Features

- **Speech input** — Hold the mic button and speak; Whisper auto-detects your language
- **Text input** — Type directly and press Enter or the send button
- **9 target languages** — English (US/GB), French, Hindi, Spanish, Japanese, Korean, Portuguese, Chinese (Mandarin)
- **Spoken output** — Kokoro TTS synthesises the translation in a native-sounding voice
- **Replay audio** — Each translation bubble has a play button to re-listen
- **Mobile-friendly** — Touch events supported on PTT button

## Architecture

```
Browser (speak / type)
        ↓
[Speech] POST /api/transcribe
  → Whisper STT (openai/whisper-small) — auto-detects language
        ↓
POST /api/translate
  → Groq LLM (llama-3.3-70b-versatile) — translation
  → Kokoro TTS (hexgrad/Kokoro-82M) — target-language voice
        ↓
Display original + translated bubble · Auto-play audio
```

## Tech Stack

| Component | Technology |
|---|---|
| STT | `openai/whisper-small` (HuggingFace Transformers) |
| Translation LLM | Groq API — `llama-3.3-70b-versatile` |
| TTS | `hexgrad/Kokoro-82M` via `kokoro` package |
| Backend | Flask 3 |
| Frontend | Vanilla JS + MediaRecorder API |

## Prerequisites

- Python 3.10+
- `ffmpeg` (for audio conversion):  `sudo apt install ffmpeg`
- `espeak-ng` (for TTS in non-English languages): `sudo apt install espeak-ng`
- Groq API key — free at [console.groq.com](https://console.groq.com)

## Setup

```bash
# 1. Clone the repository
git clone https://github.com/arvindsoni2/translator_chatbot.git
cd translator_chatbot

# 2. Create virtual environment
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Configure environment
cp .env.example .env
# Edit .env and add your GROQ_API_KEY

# 5. Run
python app.py
# Open http://localhost:5000
```

## Supported Languages & Voices

| Language | Kokoro Voice |
|---|---|
| English (US) | `af_heart` |
| English (GB) | `bf_emma` |
| French | `ff_siwis` |
| Hindi | `hf_alpha` |
| Spanish | `ef_dora` |
| Japanese | `jf_alpha` |
| Korean | `kf_alpha` |
| Portuguese | `pf_dora` |
| Chinese (Mandarin) | `zf_xiaobei` |

## API Endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/` | Web UI |
| GET | `/health` | Model status + supported languages |
| POST | `/api/transcribe` | Audio (FormData) → `{ transcript }` |
| POST | `/api/translate` | `{ text, target_lang }` → `{ translated_text, audio_b64, target_label }` |

## Configuration (`.env`)

```
GROQ_API_KEY=your_key_here
FLASK_SECRET_KEY=random_string
FLASK_DEBUG=false
FLASK_PORT=5000
```
