#!/usr/bin/env python3
"""Voz da Machina: modo ao vivo (avatar flutuante) e comando único por atalho.

- Avatar flutuante ligado (``live``): o microfone fica aberto e a Machina responde
  a cada fala, sem palavra de ativação.
- Mudo (``muted``): o microfone é fechado, mas o modo ao vivo continua ligado.
- Avatar desligado: microfone fechado; a Machina atende pelo chat.
- Shift+Insert: ao vivo, alterna o mudo; fora dele, grava um único comando.

O servidor guarda os estados em ``/v1/avatar/state`` e inicia este processo.
"""

import io
import logging
import os
import re
import socket
import sys
import threading
import time
import wave
from collections import deque
from typing import Any, Callable, Optional

import numpy as np
import requests

SAMPLE_RATE = 16000
CHUNK = 1024
CHUNKS_PER_SECOND = SAMPLE_RATE / CHUNK
LIVE_SILENCE_SECONDS = 1.2  # pausa que encerra uma fala no modo ao vivo
MIN_SPEECH_CHUNKS = 4  # ~0,25 s: descarta estalos e cliques
MAX_UTTERANCE_SECONDS = 30
HISTORY_MESSAGES = 40
MACHINA_API = "http://127.0.0.1:5701"
SINGLE_INSTANCE_PORT = 5702  # evita dois assistentes respondendo ao mesmo tempo
VOICE_PROMPT = (
    "Você é o Machina e está conversando por voz. Responda em português "
    "do Brasil, em poucas frases, sem markdown, listas ou emojis. O que você "
    "recebe vem de reconhecimento de fala e pode ter palavras trocadas: entenda "
    "pelo sentido. Se não der para entender, pergunte em vez de adivinhar."
)

logger = logging.getLogger("machina.voice")
_tts_cache: Optional[Any] = None


# ── Servidor ───────────────────────────────────────────────────────────────
def _headers() -> dict[str, str]:
    key = os.environ.get("OPENJARVIS_API_KEY", "").strip()
    return {"Authorization": f"Bearer {key}"} if key else {}


def _post(path: str, payload: dict[str, Any]) -> None:
    try:
        requests.post(
            f"{MACHINA_API}/v1/avatar/{path}",
            json=payload,
            headers=_headers(),
            timeout=2,
        )
    except requests.RequestException as exc:
        logger.debug("Servidor indisponível (%s): %s", path, exc)


def set_avatar_active(active: bool) -> None:
    _post("active", {"active": active})


def set_avatar_listening(active: bool) -> None:
    _post("listening", {"active": active})


def report_error(message: str) -> None:
    """Mostra o problema na tela em vez de falhar em silêncio."""
    logger.error(message)
    _post("voice_error", {"error": message})


class LiveFlags:
    """Espelho local de ``live``/``muted``; o laço de áudio nunca espera a rede."""

    def __init__(self) -> None:
        self.live = False
        self.muted = False

    @property
    def open_mic(self) -> bool:
        return self.live and not self.muted

    def refresh(self) -> None:
        try:
            state = requests.get(
                f"{MACHINA_API}/v1/avatar/state", headers=_headers(), timeout=2
            ).json()
        except (requests.RequestException, ValueError):
            state = {}  # sem servidor não há quem responda: fecha o microfone
        was_live = self.live
        self.live = bool(state.get("live"))
        self.muted = bool(state.get("muted"))
        if was_live and not self.live:
            stop_speaking()

    def watch(self) -> None:
        while True:
            self.refresh()
            time.sleep(0.4)


flags = LiveFlags()


# ── Áudio ──────────────────────────────────────────────────────────────────
def _rms(data: bytes) -> float:
    shorts = np.frombuffer(data[: len(data) // 2 * 2], dtype="int16")
    return (
        float(np.sqrt(np.mean(shorts.astype("float64") ** 2))) if len(shorts) else 0.0
    )


def record_utterance(
    read_chunk: Callable[[], bytes],
    keep_going: Callable[[], bool],
    *,
    threshold: float,
    silence_seconds: float = LIVE_SILENCE_SECONDS,
    max_wait_seconds: Optional[float] = None,
) -> Optional[bytes]:
    """Espera uma fala e devolve o PCM dela; ``None`` se cancelada ou sem fala.

    O limiar acompanha o ruído do ambiente (3x o trecho mais silencioso dos
    últimos segundos), então ventilador ou ar-condicionado não contam como voz.
    """
    recent: deque[float] = deque(maxlen=int(3 * CHUNKS_PER_SECOND))
    preroll: deque[bytes] = deque(maxlen=int(0.5 * CHUNKS_PER_SECOND))
    frames: list[bytes] = []
    speech = silence = waited = 0
    while keep_going():
        data = read_chunk()
        level = _rms(data)
        recent.append(level)
        loud = level > max(threshold, 3 * min(recent))
        if not frames:
            waited += 1
            preroll.append(data)
            if loud:
                frames, speech, silence = list(preroll), 1, 0
            elif max_wait_seconds and waited >= max_wait_seconds * CHUNKS_PER_SECOND:
                return None
            continue
        frames.append(data)
        speech, silence = (speech + 1, 0) if loud else (speech, silence + 1)
        if (
            silence >= silence_seconds * CHUNKS_PER_SECOND
            or len(frames) >= MAX_UTTERANCE_SECONDS * CHUNKS_PER_SECOND
        ):
            if speech >= MIN_SPEECH_CHUNKS:
                return b"".join(frames)
            frames = []
    return None


def _to_wav(pcm: bytes) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)
    return buf.getvalue()


def _open_mic() -> Any:
    import sounddevice as sd

    return sd.RawInputStream(
        samplerate=SAMPLE_RATE, channels=1, dtype="int16", blocksize=CHUNK
    )


def _threshold() -> float:
    from openjarvis.core.config import load_config

    return float(load_config().speech.silence_threshold)


def stop_speaking() -> None:
    try:
        import sounddevice as sd

        sd.stop()
    except Exception as exc:  # noqa: BLE001 — parar a fala nunca derruba o assistente
        logger.debug("Não foi possível interromper a fala: %s", exc)


# ── Fala e transcrição ─────────────────────────────────────────────────────
def speak_text(text: str) -> None:
    """Fala com a voz configurada em ``[speech]``."""
    global _tts_cache
    from openjarvis.core.config import load_config
    from openjarvis.speech._tts_discovery import (
        default_voice_for,
        get_tts_backend,
        voice_preferences,
    )
    from openjarvis.speech.voice_io import play_wav, speech_levels

    preferred, voice, speed = voice_preferences(load_config())
    if _tts_cache is None:
        _tts_cache = get_tts_backend(preferred)
    if _tts_cache is None:
        report_error(
            "Ouvi você, mas não há voz instalada para responder. "
            "Rode: uv sync --inexact --extra voice"
        )
        return
    backend_id = getattr(_tts_cache, "backend_id", "")
    if backend_id != preferred:
        voice = default_voice_for(backend_id)
    try:
        result = _tts_cache.synthesize(text, voice_id=voice, speed=speed)
        try:
            _post("speech", {"step_ms": 50, "levels": speech_levels(result.audio)})
        except Exception as exc:  # noqa: BLE001 — sem as luzes, a fala segue
            logger.debug("Sem volume da fala para o avatar: %s", exc)
        play_wav(result.audio, result.sample_rate or 24000)
    except Exception as exc:  # noqa: BLE001
        report_error(f"Não consegui falar a resposta: {exc}")


def transcribe_audio(wav: bytes) -> str:
    """Usa o modelo de fala do servidor; outra cópia aqui dobraria a memória."""
    try:
        resp = requests.post(
            f"{MACHINA_API}/v1/speech/transcribe",
            files={"file": ("fala.wav", wav, "audio/wav")},
            headers=_headers(),
            timeout=60,
        )
        if resp.status_code == 501:
            report_error("Nenhum reconhecimento de voz disponível (faster-whisper).")
            return ""
        resp.raise_for_status()
        return (resp.json().get("text") or "").strip()
    except (requests.RequestException, ValueError) as exc:
        report_error(f"Falha ao transcrever o áudio: {exc}")
        return ""


# ── Conversa ───────────────────────────────────────────────────────────────
def _server_model() -> str:
    """Modelo em uso no servidor; o ``config.toml`` só vale como reserva."""
    try:
        info = requests.get(f"{MACHINA_API}/v1/info", headers=_headers(), timeout=5)
        model = info.json().get("model")
        if model:
            return str(model)
    except (requests.RequestException, ValueError):
        pass
    from openjarvis.core.config import load_config

    return load_config().intelligence.default_model


def ask_machina(history: list[dict[str, str]]) -> str:
    try:
        resp = requests.post(
            f"{MACHINA_API}/v1/chat/completions",
            json={
                "model": _server_model(),
                "messages": [{"role": "system", "content": VOICE_PROMPT}, *history],
                "stream": False,
            },
            headers=_headers(),
            timeout=180,
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"].get("content") or ""
    except (requests.RequestException, ValueError, LookupError) as exc:
        report_error(f"O Machina não respondeu: {exc}")
        return ""
    return re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL).strip()


def handle_utterance(pcm: bytes, history: list[dict[str, str]]) -> None:
    """Transcreve, responde e fala. ``history`` é atualizado no lugar."""
    set_avatar_active(True)
    try:
        text = transcribe_audio(_to_wav(pcm))
        if not text:
            return
        logger.info("Você: %s", text)
        history.append({"role": "user", "content": text})
        answer = ask_machina(history)
        if not answer:
            history.pop()
            return
        history.append({"role": "assistant", "content": answer})
        del history[:-HISTORY_MESSAGES]
        logger.info("Machina: %s", answer)
        speak_text(answer)
    finally:
        set_avatar_active(False)


def live_session(history: list[dict[str, str]]) -> None:
    """Mantém o microfone aberto até o mudo ou o fim do modo ao vivo."""
    with _open_mic() as mic:
        set_avatar_listening(True)
        try:
            while flags.open_mic:
                pcm = record_utterance(
                    lambda: bytes(mic.read(CHUNK)[0]),
                    lambda: flags.open_mic,
                    threshold=_threshold(),
                )
                if pcm is None:
                    break
                mic.stop()  # a Machina não pode ouvir a própria voz
                set_avatar_listening(False)
                handle_utterance(pcm, history)
                if flags.open_mic:
                    mic.start()
                    set_avatar_listening(True)
        finally:
            set_avatar_listening(False)


def single_command() -> None:
    """Shift+Insert fora do modo ao vivo: grava, responde e fecha o microfone."""
    try:
        with _open_mic() as mic:
            set_avatar_listening(True)
            pcm = record_utterance(
                lambda: bytes(mic.read(CHUNK)[0]),
                lambda: not flags.live,
                threshold=_threshold(),
                max_wait_seconds=8,
            )
    except Exception as exc:  # noqa: BLE001
        report_error(f"Não consegui abrir o microfone: {exc}")
        return
    finally:
        set_avatar_listening(False)
    if pcm:
        handle_utterance(pcm, [])


def setup_hotkey(pressed: threading.Event) -> None:
    try:
        from pynput import keyboard

        keyboard.GlobalHotKeys({"<shift>+<insert>": pressed.set}).start()
    except Exception as exc:  # noqa: BLE001 — o modo ao vivo funciona sem o atalho
        logger.warning("Atalho Shift+Insert indisponível: %s", exc)


def main_loop() -> None:
    hotkey = threading.Event()
    setup_hotkey(hotkey)
    threading.Thread(target=flags.watch, daemon=True).start()
    threading.Thread(target=_hotkey_loop, args=(hotkey,), daemon=True).start()
    history: list[dict[str, str]] = []
    while True:
        if flags.open_mic:
            try:
                live_session(history)
            except Exception as exc:  # noqa: BLE001
                report_error(f"Não consegui abrir o microfone: {exc}")
                time.sleep(3)
        else:
            if not flags.live:
                history.clear()
            time.sleep(0.2)


def _hotkey_loop(pressed: threading.Event) -> None:
    while True:
        pressed.wait()
        if flags.live:
            _post("muted", {"active": not flags.muted})
        else:
            single_command()
        pressed.clear()


if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        stream=sys.stdout,
    )
    lock = socket.socket()
    try:
        lock.bind(("127.0.0.1", SINGLE_INSTANCE_PORT))
        lock.listen(1)
    except OSError:
        logger.info("O assistente de voz já está em execução.")
        sys.exit(0)
    main_loop()
