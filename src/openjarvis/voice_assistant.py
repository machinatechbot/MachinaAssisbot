#!/usr/bin/env python3
"""Voice assistant "Ei Machina" - Wake word detection + chat via API.

Features:
- Continuous microphone listening for wake word "Ei Machina"
- Records command after wake word
- Transcribes using project speech backends (faster-whisper preferred)
- Sends to Machina orchestrator API
- Receives response and plays via project TTS backends (kokoro preferred)
- Controls MachinaAvatar active state via HTTP

Dependencies (already in venv):
- requests, numpy (core)
- Optional: sounddevice for mic I/O
- Project speech backends: faster-whisper, kokoro-tts
"""

import io
import sys
import time
import json
import logging
import os
from pathlib import Path
from dataclasses import dataclass
from typing import Optional, Any

import numpy as np
import requests
from pynput import keyboard  # Hotkey support (Shift+Insert)

# ── Project speech subsystem ──────────────────────────────────────────────
from openjarvis.speech._discovery import get_speech_backend
from openjarvis.speech._tts_discovery import get_tts_backend, voice_preferences
from openjarvis.core.registry import SpeechRegistry, TTSRegistry
from openjarvis.speech.voice_io import play_wav
import winsound

# ── Configuration ──────────────────────────────────────────────────────────
DEFAULT_SAMPLE_RATE = 16000
CHANNELS = 1
CHUNK = 1024
def _speech_cfg():
    """Read [speech] microphone tuning from config, with sane fallbacks."""
    try:
        from openjarvis.core.config import load_config
        s = load_config().speech
        return s
    except Exception:
        class _F:
            silence_threshold = 20
            silence_seconds = 8.0
        return _F()

_s = _speech_cfg()
SILENCE_THRESHOLD = int(getattr(_s, "silence_threshold", 20))   # RMS threshold (lower = more sensitive)
SILENCE_SECONDS = float(getattr(_s, "silence_seconds", 8.0))   # seconds of silence before stopping
WAKE_WORD = "ei machina"  # Wake word to trigger assistant
# Ordem importa: frases mais longas primeiro para evitar match parcial
ALTERNATE_WAKE_WORDS = ["machina na escuta?", "ai parceiro", "machina"]  # Alternate wake words
MACHINA_API = "http://localhost:5701"  # Machina API base URL
CHAT_ENDPOINT = "/v1/chat/completions"       # Chat endpoint (OpenAI-compatible)

# ── State ──────────────────────────────────────────────────────────────────
listening = False
avatar_active = False
hotkey_active = False  # True when hotkey is actively listening
_stt_cache: Optional[Any] = None
_tts_cache: Optional[Any] = None

# Audio feedback files
VOZON_WAV = Path(__file__).parent.parent.parent / "vozon.wav"
VOZOFF_WAV = Path(__file__).parent.parent.parent / "vozoff.wav"


def play_feedback_sound(sound_type: str = "on") -> None:
    """Play audio feedback for listening state changes."""
    try:
        from openjarvis.speech.voice_io import play_wav
        import wave

        sound_file = VOZON_WAV if sound_type == "on" else VOZOFF_WAV
        if sound_file.exists():
            with open(sound_file, "rb") as f:
                audio_data = f.read()
            # Detect sample rate from WAV header
            with wave.open(sound_file, "rb") as wf:
                sr = wf.getframerate()
            play_wav(audio_data, sr)
        else:
            # Fallback to beep if file not found
            _beep(800 if sound_type == "on" else 400, 200)
    except Exception as e:
        logging.debug(f"Could not play feedback sound: {e}")
        _beep(800 if sound_type == "on" else 400, 200)

# ── Audio Helpers ──────────────────────────────────────────────────────────
def _rms(data: bytes) -> float:
    """Compute RMS amplitude of 16-bit PCM bytes."""
    n = len(data) // 2
    if n == 0:
        return 0.0
    shorts = np.frombuffer(data[: n * 2], dtype="int16")
    return float(np.sqrt(np.mean(shorts.astype("float64") ** 2)))

def record_until_silence(
    *,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    silence_threshold: int = SILENCE_THRESHOLD,
    silence_seconds: float = SILENCE_SECONDS,
    max_seconds: int = 15,
) -> Optional[bytes]:
    """Record from microphone until silence detected.

    Returns raw WAV bytes (16-bit mono) or None on error/timeout.
    Falls back to beep-only feedback if sounddevice is unavailable.
    """
    try:
        import sounddevice as sd
    except ImportError:
        logging.error("sounddevice não disponível - gravação desabilitada. "
                      "Instale com: pip install sounddevice")
        # Notify user via beep that recording is unavailable
        _beep(400, 200)
        return None

    frames: list[bytes] = []
    silence_count = 0
    silence_chunks = int(silence_seconds * (sample_rate / CHUNK))
    max_chunks = int(max_seconds * (sample_rate / CHUNK))
    has_speech = False

    try:
        with sd.RawInputStream(
            samplerate=sample_rate,
            channels=CHANNELS,
            dtype="int16",
            blocksize=CHUNK,
        ) as stream:
            for _ in range(max_chunks):
                raw, _ = stream.read(CHUNK)
                data = bytes(raw)
                frames.append(data)

                amplitude = _rms(data)
                if amplitude > silence_threshold:
                    has_speech = True
                    silence_count = 0
                elif has_speech:
                    silence_count += 1
                    if silence_count >= silence_chunks:
                        break

        if not has_speech:
            logging.warning("Nenhuma fala detectada dentro do timeout")
            return None

        # Convert to WAV bytes
        buf = io.BytesIO()
        import wave
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(CHANNELS)
            wf.setsampwidth(2)  # 16-bit
            wf.setframerate(sample_rate)
            wf.writeframes(b"".join(frames))
        return buf.getvalue()

    except Exception as e:
        logging.error(f"Erro na gravação de áudio: {e}")
        return None

# ── TTS Helper ─────────────────────────────────────────────────────────────
def _tts_backend():
    """Cached TTS backend using the configured preference."""
    global _tts_cache
    if _tts_cache is None:
        from openjarvis.core.config import load_config
        from openjarvis.speech._tts_discovery import voice_preferences

        preferred, _, _ = voice_preferences(load_config())
        _tts_cache = get_tts_backend(preferred)
    return _tts_cache

def speak_text(text: str, voice: str = "", speed: float = 1.0) -> None:
    """Synthesize text to speech using project TTS backends."""
    tts = _tts_backend()
    if tts is None:
        logging.warning("Nenhum backend TTS disponível - TTS desabilitado")
        # Notify user via beep that TTS is unavailable
        _beep(400, 200)
        return
    try:
        from openjarvis.speech.voice_io import play_wav
        from openjarvis.speech._tts_discovery import (
            default_voice_for,
            voice_preferences,
        )
        from openjarvis.core.config import load_config

        # Config manda: voice_id e speed vêm do config.toml
        preferred, cfg_voice, cfg_speed = voice_preferences(load_config())
        backend_id = getattr(tts, "backend_id", "")
        voice_id = voice or (
            cfg_voice
            if backend_id == preferred
            else default_voice_for(backend_id)
        )
        result = tts.synthesize(text, voice_id=voice_id, speed=speed or cfg_speed)
        play_wav(result.audio, result.sample_rate or 24000)
        logging.info(f"Falando ({voice_id}): {text[:60]}...")
    except Exception as e:
        logging.error(f"Erro no TTS: {e}")

# ── Avatar Control ─────────────────────────────────────────────────────────
AVATAR_ACTIVE_URL = "/v1/avatar/active"
AVATAR_LISTENING_URL = "/v1/avatar/listening"
AVATAR_LIVE_URL = "/v1/avatar/live"

_AVATAR_LIVE_CACHE: tuple[bool, float] = (False, 0.0)

def is_avatar_live() -> bool:
    """Live mode keeps listening across commands when enabled via POST /v1/avatar/live."""
    global _AVATAR_LIVE_CACHE
    now = time.monotonic()
    if now - _AVATAR_LIVE_CACHE[1] < 5:
        return _AVATAR_LIVE_CACHE[0]
    try:
        resp = requests.get(f"{MACHINA_API}/v1/avatar/state", timeout=2)
        live = bool(resp.json().get("live"))
    except Exception:
        live = False
    _AVATAR_LIVE_CACHE = (live, now)
    return live

def set_avatar_active(active: bool) -> None:
    """Tell the frontend to set MachinaAvatar active state."""
    global avatar_active
    try:
        requests.post(
            f"{MACHINA_API}{AVATAR_ACTIVE_URL}",
            json={"active": active},
            timeout=2,
        )
        avatar_active = active
        logging.info(f"Avatar set ativo={active}")
    except Exception as e:
        logging.debug(f"Could not set avatar state: {e}")

def set_avatar_listening(active: bool) -> None:
    """Tell the frontend to set MachinaAvatar listening state."""
    try:
        requests.post(
            f"{MACHINA_API}{AVATAR_LISTENING_URL}",
            json={"active": active},
            timeout=2,
        )
        logging.info(f"Avatar set listening={active}")
    except Exception as e:
        logging.debug(f"Could not set avatar listening state: {e}")

# ── Transcription ──────────────────────────────────────────────────────────
def _stt_backend():
    """Cached STT backend (faster-whisper preferred)."""
    global _stt_cache
    if _stt_cache is None:
        from openjarvis.core.config import load_config

        _stt_cache = get_speech_backend(load_config())
    return _stt_cache

def transcribe_audio(audio_bytes: bytes, *, hotwords: Optional[str] = None) -> Optional[str]:
    """Transcribe audio bytes using project speech backends."""
    stt = _stt_backend()
    if stt is None:
        logging.warning("Nenhum backend STT disponível - transcrição desabilitada")
        return None
    try:
        from openjarvis.core.config import load_config
        config = load_config()
        language = getattr(config.speech, "language", "pt")
        result = stt.transcribe(audio_bytes, format="wav", language=language, hotwords=hotwords)
        text = (result.text or "").strip() if result else ""
        if text:
            logging.info(f"Transcrito ({result.language}): {text[:80]}...")
        return text or None
    except Exception as e:
        logging.error(f"Erro na transcrição: {e}")
        return None

# ── Chat with Machina ──────────────────────────────────────────────────────
def send_to_machina(text: str) -> Optional[str]:
    """Send text to Machina orchestrator and get response."""
    global avatar_active
    try:
        from openjarvis.core.config import load_config
        cfg = load_config()
        model = cfg.intelligence.default_model
        max_tokens = getattr(cfg.intelligence, "max_tokens", 512)

        # Set avatar to active while thinking
        set_avatar_active(True)
        
        resp = requests.post(
            f"{MACHINA_API}{CHAT_ENDPOINT}",
            json={"model": model, "messages": [{"role": "user", "content": text}], "max_tokens": max_tokens, "stream": False},
            timeout=120,
        )
        
        if resp.status_code == 200:
            data = resp.json()
            response = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            # Live mode keeps the avatar active across commands
            if not is_avatar_live():
                set_avatar_active(False)
            logging.info(f"Resposta do Machina: {response[:80]}...")
            return response
        else:
            logging.error(f"Erro {resp.status_code} da API: {resp.text}")
            if not is_avatar_live():
                set_avatar_active(False)
            return None
    except Exception as e:
        logging.error(f"Erro ao conectar com Machina: {e}")
        if not is_avatar_live():
            set_avatar_active(False)
        return None

# ── Wake Word Detection ────────────────────────────────────────────────────
def detect_wake_word(audio_bytes: bytes, wake_word: str = WAKE_WORD) -> bool:
    """Check if audio contains the wake word."""
    try:
        text = transcribe_audio(audio_bytes, hotwords="ei machina machina")
        if text:
            lc = text.lower()
            # Check exact wake word first
            if wake_word in lc:
                return True
            # Check alternate wake words
            for alt in ALTERNATE_WAKE_WORDS:
                if alt in lc:
                    return True
            return "machina" in lc
        return False
    except:
        return False

def _beep(frequency: int = 800, duration: int = 100) -> None:
    """Play a short beep for audio feedback."""
    try:
        winsound.Beep(frequency, duration)
    except Exception:
        pass

# ── Hotkey Handler ────────────────────────────────────────────────────────
def _on_hotkey() -> None:
    """Handle Shift+Insert hotkey for voice activation."""
    global hotkey_active

    if hotkey_active:
        # Deactivate hotkey mode
        hotkey_active = False
        set_avatar_listening(False)
        set_avatar_active(False)
        play_feedback_sound("off")
        logging.info("Modo hotkey DESATIVADO")
        return

    # Activate hotkey mode - wait for voice command
    hotkey_active = True
    set_avatar_active(True)
    set_avatar_listening(True)
    play_feedback_sound("on")
    logging.info("Modo hotkey ATIVADO - Fale agora!")

    # Record the command
    command_audio = record_until_silence(max_seconds=15)

    hotkey_active = False
    if not is_avatar_live():
        set_avatar_listening(False)
        set_avatar_active(False)

    if command_audio:
        text = transcribe_audio(command_audio)
        if text:
            text = text.strip()
            logging.info(f"Comando (hotkey): {text}")

            # Send to Machina
            response = send_to_machina(text)
            if response:
                speak_text(response)
                play_feedback_sound("off")
            else:
                play_feedback_sound("off")
        else:
            logging.warning("Não foi possível transcrever o comando")
            play_feedback_sound("off")
    else:
        logging.warning("Não foi possível gravar o comando")
        play_feedback_sound("off")


def setup_hotkey() -> None:
    """Setup Shift+Insert hotkey listener using pynput."""
    try:
        # Use GlobalHotKeys for Shift+Insert
        hotkeys = keyboard.GlobalHotKeys({
            '<shift>+<insert>': _on_hotkey,
        })
        hotkeys.start()
        logging.info("HotKey Shift+Insert registrado com sucesso (pynput)")
    except Exception as e:
        logging.warning(f"Não foi possível registrar hotkey: {e}")


# ── Main Loop ──────────────────────────────────────────────────────────────
def main_loop() -> None:
    """Main assistant loop - listens for wake word and processes voice."""
    global listening

    logging.info("=== Machina Voice Assistant Starting ===")
    logging.info(f"Wake word: '{WAKE_WORD}' (em português)")
    logging.info(f"Palavras alternativas: {', '.join(ALTERNATE_WAKE_WORDS)}")
    logging.info(f"API: {MACHINA_API}")
    logging.info("Ouvindo microfone... Diga 'Ei Machina', 'Machina', 'Machina na escuta?' ou 'ai parceiro'")
    logging.info("Pressione Shift+Insert para ativar modo voz (ou Ctrl+C para sair)")
    logging.info("Pressione Ctrl+C para sair")

    # Setup hotkey
    setup_hotkey()

    # We'll do continuous listening with a short buffer
    # Check every ~1 second for wake word

    try:
        while True:
            # Record a short chunk
            logging.debug("Checking for wake word...")
            audio = record_until_silence(max_seconds=5)

            if audio:
                # Check for wake word
                if detect_wake_word(audio):
                    _beep(800, 150)  # Audio feedback: wake word detected
                    logging.info("Wake word detectado!")
                    # Small cooldown to avoid double-trigger
                    time.sleep(0.5)

                    # Now record the actual command
                    logging.info("Gravando comando...")
                    listening = True
                    set_avatar_active(True)
                    set_avatar_listening(True)
                    _beep(600, 100)  # Audio feedback: recording started

                    command_audio = record_until_silence(max_seconds=30)

                    listening = False
                    if not is_avatar_live():
                        set_avatar_listening(False)

                    if command_audio:
                        text = transcribe_audio(command_audio)
                        if text:
                            text = text.strip()
                            logging.info(f"Comando: {text}")

                            # Remove wake word if present
                            if text.lower().startswith(WAKE_WORD):
                                text = text.lower().replace(WAKE_WORD, "").strip()

                            # Detect which wake word was used (check for "machina na escuta?" first since it contains "machina")
                            lc = text.lower()
                            triggered_by = None
                            for alt in ALTERNATE_WAKE_WORDS:
                                alt_lc = alt.lower()
                                if alt_lc in lc:
                                    triggered_by = alt
                                    break
                            if triggered_by is None and "machina" in lc:
                                triggered_by = "machina"

                            # Handle different wake words with different responses
                            if triggered_by == "ai parceiro":
                                # Response: "ai parceiro" -> friendly greeting
                                if text:
                                    response = f"Oi! Como posso ajudar, {text}?"
                                else:
                                    response = "Oi! Como posso ajudar?"
                                if response:
                                    speak_text(response)
                                    _beep(400, 200)  # Friendly beep
                            elif triggered_by == "machina":
                                # Default Machina response
                                if text:
                                    response = send_to_machina(text)
                                    if response:
                                        speak_text(response)
                                        _beep(800, 150)  # Completion beep
                                else:
                                    # Just acknowledge "Machina"
                                    speak_text("Sim, estou aqui!")
                                    _beep(600, 100)
                            elif triggered_by == "machina na escuta?":
                                # Ask if listening - confirm state using local flag
                                is_listening_state = "estou ouvindo" if listening else "não estou ouvindo"
                                speak_text(f"Sim, {is_listening_state}!")
                                _beep(800, 150)
                            else:
                                # "Ei Machina" (default) or unknown - normal processing
                                if text:
                                    # Send to Machina
                                    response = send_to_machina(text)
                                    if response:
                                        speak_text(response)
                                        _beep(800, 150)  # Completion beep
                                else:
                                    logging.warning("Comando vazio após remover wake word")
                        else:
                            logging.warning("Não foi possível transcrever o comando")
                    else:
                        logging.warning("Não foi possível gravar o comando")

                    # Live mode keeps the avatar active across commands
                    if not is_avatar_live():
                        set_avatar_active(False)

                    # Wait before next listen to avoid rapid triggering
                    time.sleep(1.0)
                else:
                    # No wake word, small pause
                    time.sleep(0.3)
            else:
                # No audio, wait a bit
                time.sleep(0.5)

    except KeyboardInterrupt:
        logging.info("Encerrando assistente de voz...")
    finally:
        if not is_avatar_live():
            set_avatar_active(False)
        logging.info("=== Machina Voice Assistant Stopped ===")

# ── Entry point ────────────────────────────────────────────────────────────
if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        handlers=[
            logging.StreamHandler(sys.stdout)
        ],
    )
    
    # Runtime guard: check for available speech backends
    from openjarvis.core.config import load_config
    from openjarvis.speech._discovery import get_speech_backend
    from openjarvis.speech._tts_discovery import get_tts_backend
    
    cfg = load_config()
    stt = get_speech_backend(cfg)
    preferred, _, _ = voice_preferences(cfg)
    tts = get_tts_backend(preferred)
    
    missing = []
    if stt is None:
        missing.append("STT (faster-whisper or out-of-the-box)")
    if tts is None:
        missing.append("TTS (kokoro or out-of-the-box)")
    
    if missing:
        logging.warning("Backends não disponíveis no runtime: %s", ", ".join(missing))
        logging.warning("Some features may be limited. Install with:")
        if "STT" in str(missing):
            logging.warning("  pip install faster-whisper")
        if "TTS" in str(missing):
            logging.warning("  pip install kokoro-tts")
        # Beep to alert user
        _beep(400, 300)
    
    # Suppress some warnings
    import warnings
    warnings.filterwarnings("ignore")
    
    # Also suppress faster-whisper warnings
    warnings.filterwarnings("ignore", category=UserWarning, module="faster-whisper")
    
    main_loop()