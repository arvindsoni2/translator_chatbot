/**
 * app.js — Translator Voice Assistant frontend logic
 *
 * Two input paths share the same translation pipeline:
 *
 *   [Speech] PTT hold → MediaRecorder → POST /api/transcribe
 *                         ↓ transcript
 *   [Text]   Type → Send button / Enter
 *                         ↓ text
 *                    POST /api/translate → show dual bubbles + play audio
 */

'use strict';

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------
const chatContainer = document.getElementById('chat-container');
const statusEl      = document.getElementById('status');
const pttButton     = document.getElementById('ptt-button');
const clearBtn      = document.getElementById('clear-btn');
const langSelect    = document.getElementById('lang-select');
const textInput     = document.getElementById('text-input');
const sendBtn       = document.getElementById('send-btn');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let mediaRecorder   = null;
let recordedChunks  = [];
let isRecording     = false;
let currentAudio    = null;    // HTMLAudioElement currently playing
let processingLock  = false;   // Prevent overlapping requests
let thinkingRow     = null;    // Animated "translating…" bubble row

// ---------------------------------------------------------------------------
// Status helper
// ---------------------------------------------------------------------------
function setStatus(text, state = 'idle') {
  statusEl.textContent = text;
  statusEl.className   = `status ${state}`;
}

// ---------------------------------------------------------------------------
// Populate language dropdown from /health
// ---------------------------------------------------------------------------
async function loadLanguages() {
  try {
    const res  = await fetch('/health');
    const data = await res.json();

    if (!data.models_loaded) {
      setStatus('Loading models, please wait…', 'processing');
      setTimeout(loadLanguages, 3000);
      return;
    }

    const languages = data.supported_languages || [];
    langSelect.innerHTML = '';

    languages.forEach((lang, idx) => {
      const opt   = document.createElement('option');
      opt.value   = lang.id;
      opt.textContent = lang.label;
      if (idx === 0) opt.selected = true;
      langSelect.appendChild(opt);
    });

    setStatus('Ready', 'idle');
  } catch {
    setTimeout(loadLanguages, 3000);
  }
}

// ---------------------------------------------------------------------------
// Welcome screen
// ---------------------------------------------------------------------------
function removeWelcome() {
  const welcome = chatContainer.querySelector('.welcome');
  if (welcome) welcome.remove();
}

// ---------------------------------------------------------------------------
// Translation pair rendering
//
// Each exchange renders as:
//   .pair
//     .bubble-row.original  → "Original" label + blue bubble (right)
//     .bubble-row.translation → "Translation" label + play btn + teal bubble (left)
// ---------------------------------------------------------------------------
function appendTranslationPair(originalText, translatedText, targetLabel, audioB64) {
  removeWelcome();

  const pair = document.createElement('div');
  pair.className = 'pair';

  // --- Original bubble (right side) ---
  const origRow = document.createElement('div');
  origRow.className = 'bubble-row original';

  const origLabel = document.createElement('div');
  origLabel.className = 'bubble-label';
  origLabel.innerHTML = `
    <span class="lang-chip original-chip">Original</span>
  `;

  const origBubble = document.createElement('div');
  origBubble.className = 'bubble original';
  origBubble.textContent = originalText;

  origRow.appendChild(origLabel);
  origRow.appendChild(origBubble);

  // --- Translation bubble (left side) ---
  const translRow = document.createElement('div');
  translRow.className = 'bubble-row translation';

  const translLabel = document.createElement('div');
  translLabel.className = 'bubble-label';

  const langChip = document.createElement('span');
  langChip.className   = 'lang-chip transl-chip';
  langChip.textContent = targetLabel;
  translLabel.appendChild(langChip);

  // Play button — only if we have audio
  if (audioB64) {
    const playBtn = document.createElement('button');
    playBtn.className   = 'play-btn';
    playBtn.title       = 'Play translation';
    playBtn.setAttribute('aria-label', 'Play translation');
    playBtn.innerHTML   = `
      <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor">
        <path d="M0 0l10 6-10 6z"/>
      </svg>
    `;
    playBtn.addEventListener('click', () => {
      playBase64Wav(audioB64);
    });
    translLabel.appendChild(playBtn);
  }

  const translBubble = document.createElement('div');
  translBubble.className = 'bubble translation';
  translBubble.textContent = translatedText;

  translRow.appendChild(translLabel);
  translRow.appendChild(translBubble);

  pair.appendChild(origRow);
  pair.appendChild(translRow);
  chatContainer.appendChild(pair);
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

// ---------------------------------------------------------------------------
// Thinking bubble (shown while waiting for translation)
// ---------------------------------------------------------------------------
function showThinkingBubble() {
  removeWelcome();
  const row = document.createElement('div');
  row.className = 'bubble-row translation';

  const label = document.createElement('div');
  label.className = 'bubble-label';
  label.innerHTML = `<span class="lang-chip transl-chip">Translating…</span>`;

  const bubble = document.createElement('div');
  bubble.className = 'thinking-bubble';
  bubble.innerHTML = '<div class="dot"></div><div class="dot"></div><div class="dot"></div>';

  row.appendChild(label);
  row.appendChild(bubble);
  chatContainer.appendChild(row);
  chatContainer.scrollTop = chatContainer.scrollHeight;
  thinkingRow = row;
}

function removeThinkingBubble() {
  if (thinkingRow) {
    thinkingRow.remove();
    thinkingRow = null;
  }
}

// ---------------------------------------------------------------------------
// Audio playback
// ---------------------------------------------------------------------------
function playBase64Wav(b64String, onEnd) {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }

  const binary = atob(b64String);
  const bytes  = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const blob = new Blob([bytes], { type: 'audio/wav' });
  const url  = URL.createObjectURL(blob);

  currentAudio = new Audio(url);
  currentAudio.addEventListener('ended', () => {
    URL.revokeObjectURL(url);
    currentAudio = null;
    if (onEnd) onEnd();
  });
  currentAudio.addEventListener('error', () => {
    URL.revokeObjectURL(url);
    currentAudio = null;
    if (onEnd) onEnd();
  });

  currentAudio.play().catch(() => { if (onEnd) onEnd(); });
}

// ---------------------------------------------------------------------------
// Core translation pipeline — called with the final text to translate
// ---------------------------------------------------------------------------
async function runTranslation(text) {
  const targetLang = langSelect.value;
  if (!targetLang) {
    setStatus('Please select a target language', 'error');
    setTimeout(() => setStatus('Ready', 'idle'), 2500);
    unlock();
    return;
  }

  setStatus('Translating…', 'processing');
  showThinkingBubble();

  let translatedText = '';
  let audioB64       = null;
  let targetLabel    = targetLang;

  try {
    const res  = await fetch('/api/translate', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ text, target_lang: targetLang }),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Translation failed');
    translatedText = (data.translated_text || '').trim();
    audioB64       = data.audio_b64 || null;
    targetLabel    = data.target_label || targetLang;
    if (data.tts_error) console.warn('TTS error (text-only):', data.tts_error);
  } catch (err) {
    removeThinkingBubble();
    setStatus(`Error: ${err.message}`, 'error');
    setTimeout(() => setStatus('Ready', 'idle'), 3000);
    unlock();
    return;
  }

  removeThinkingBubble();

  if (translatedText) {
    appendTranslationPair(text, translatedText, targetLabel, audioB64);
  }

  if (audioB64) {
    setStatus('Speaking…', 'speaking');
    playBase64Wav(audioB64, () => {
      setStatus('Ready', 'idle');
      unlock();
    });
  } else {
    setStatus('Ready', 'idle');
    unlock();
  }
}

// ---------------------------------------------------------------------------
// Text input submit
// ---------------------------------------------------------------------------
async function handleTextSubmit() {
  const text = textInput.value.trim();
  if (!text || processingLock) return;

  textInput.value = '';
  lock();
  await runTranslation(text);
}

sendBtn.addEventListener('click', handleTextSubmit);

textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleTextSubmit();
  }
});

// ---------------------------------------------------------------------------
// MediaRecorder — recording
// ---------------------------------------------------------------------------
async function startRecording() {
  if (isRecording || processingLock) return;

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    setStatus('Microphone access denied — check browser settings', 'error');
    return;
  }

  recordedChunks = [];

  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : 'audio/mp4';

  try {
    mediaRecorder = new MediaRecorder(stream, { mimeType });
  } catch {
    mediaRecorder = new MediaRecorder(stream);
  }

  mediaRecorder.addEventListener('dataavailable', (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  });

  mediaRecorder.addEventListener('stop', () => {
    stream.getTracks().forEach((t) => t.stop());
    handleRecordingStop();
  });

  mediaRecorder.start(100);
  isRecording = true;
  pttButton.classList.add('recording');
  pttButton.setAttribute('aria-pressed', 'true');
  setStatus('Recording…', 'recording');
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  if (mediaRecorder.state !== 'inactive') mediaRecorder.stop();
  isRecording = false;
  pttButton.classList.remove('recording');
  pttButton.setAttribute('aria-pressed', 'false');
}

// ---------------------------------------------------------------------------
// After recording stops — transcribe then translate
// ---------------------------------------------------------------------------
async function handleRecordingStop() {
  if (!recordedChunks.length) {
    setStatus('Ready', 'idle');
    return;
  }

  lock();

  const mimeType  = recordedChunks[0]?.type || 'audio/webm';
  const audioBlob = new Blob(recordedChunks, { type: mimeType });
  recordedChunks  = [];

  // Step 1: Transcribe speech → text
  setStatus('Transcribing…', 'processing');

  const formData = new FormData();
  formData.append('audio', audioBlob, 'recording.webm');

  let transcript;
  try {
    const res  = await fetch('/api/transcribe', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Transcription failed');
    transcript = (data.transcript || '').trim();
  } catch (err) {
    setStatus(`Error: ${err.message}`, 'error');
    setTimeout(() => setStatus('Ready', 'idle'), 3000);
    unlock();
    return;
  }

  if (!transcript) {
    setStatus("Didn't catch that — try again", 'error');
    setTimeout(() => setStatus('Ready', 'idle'), 2500);
    unlock();
    return;
  }

  // Step 2: Translate (reuses shared pipeline)
  await runTranslation(transcript);
}

// ---------------------------------------------------------------------------
// Lock / unlock helpers
// ---------------------------------------------------------------------------
function lock() {
  processingLock = true;
  pttButton.classList.add('disabled');
  sendBtn.disabled = true;
}

function unlock() {
  processingLock = false;
  pttButton.classList.remove('disabled');
  sendBtn.disabled = false;
}

// ---------------------------------------------------------------------------
// PTT button event listeners
// ---------------------------------------------------------------------------

// Mouse
pttButton.addEventListener('mousedown',  (e) => { e.preventDefault(); startRecording(); });
pttButton.addEventListener('mouseup',    (e) => { e.preventDefault(); stopRecording();  });
pttButton.addEventListener('mouseleave', ()  => { if (isRecording) stopRecording();     });

// Touch (mobile)
pttButton.addEventListener('touchstart', (e) => {
  e.preventDefault();
  startRecording();
}, { passive: false });

pttButton.addEventListener('touchend', (e) => {
  e.preventDefault();
  stopRecording();
}, { passive: false });

pttButton.addEventListener('touchcancel', (e) => {
  e.preventDefault();
  if (isRecording) stopRecording();
}, { passive: false });

// ---------------------------------------------------------------------------
// Clear button
// ---------------------------------------------------------------------------
clearBtn.addEventListener('click', () => {
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }

  chatContainer.innerHTML = `
    <div class="welcome">
      <div class="welcome-icon">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"/>
          <line x1="2" y1="12" x2="22" y2="12"/>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
        </svg>
      </div>
      <h2>Welcome to Translator</h2>
      <p>Choose a target language, then type or hold the mic button to speak.<br>Your words will be translated instantly.</p>
    </div>
  `;
  setStatus('Ready', 'idle');
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
loadLanguages();
