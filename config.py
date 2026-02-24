import os
from dotenv import load_dotenv

load_dotenv()

GROQ_API_KEY     = os.environ["GROQ_API_KEY"]
FLASK_SECRET_KEY = os.environ.get("FLASK_SECRET_KEY", "dev-secret-change-in-prod")
FLASK_DEBUG      = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
FLASK_PORT       = int(os.environ.get("FLASK_PORT", "5000"))

GROQ_MODEL  = "llama-3.3-70b-versatile"  # Free tier, fast, high quality
MAX_TOKENS  = 1024  # Translations can be longer than chat replies

TTS_SAMPLE_RATE = 24000  # Hz — Kokoro outputs 24 kHz
TTS_SPEED       = 1.0    # 0.5–2.0; 1.0 = normal speed
