#!/usr/bin/env python3
"""Voz da Machina: modo ao vivo (avatar flutuante) e comando único por atalho.

- Avatar flutuante ligado (``live``): o microfone fica aberto e a Machina responde
  a cada fala, sem palavra de ativação. Falar por cima interrompe a resposta.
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
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Optional

import numpy as np
import requests

SAMPLE_RATE = 16000
CHUNK = 1024
CHUNKS_PER_SECOND = SAMPLE_RATE / CHUNK
LIVE_SILENCE_SECONDS = 1.2  # pausa que encerra uma fala no modo ao vivo
MIN_SPEECH_CHUNKS = 4  # ~0,25 s: descarta estalos e cliques
MAX_UTTERANCE_SECONDS = 30
PAUSE_SECONDS = 0.35  # respiro entre as frases da resposta
LEVEL_STEP_MS = 50
HISTORY_MESSAGES = 40
MACHINA_API = "http://127.0.0.1:5701"
SINGLE_INSTANCE_PORT = 5702  # evita dois assistentes respondendo ao mesmo tempo
VOICE_PROMPT = (
    "Você é o Machina e está conversando por voz. Responda em português "
    "do Brasil, em poucas frases, sem markdown, listas ou emojis. O que você "
    "recebe vem de reconhecimento de fala e pode ter palavras trocadas: entenda "
    "pelo sentido. Se não der para entender, pergunte em vez de adivinhar. As "
    "mensagens mais antigas podem ser de conversas de outros dias."
)

# interrupção que só pede silêncio: não vira pergunta
_STOP = re.compile(
    r"\W*(ei\W+|ok\W+|machina\W+)*"
    r"(para|pare|parou|chega|basta|sil[êe]ncio|cala a boca|quieto|pode parar)"
    r"(\W+(de falar|machina|por favor|a[íi]|já|agora|tá bom|obrigad[oa]))*\W*",
    re.IGNORECASE,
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
    started: Optional[list[bytes]] = None,
) -> Optional[bytes]:
    """Espera uma fala e devolve o PCM dela; ``None`` se cancelada ou sem fala.

    ``started`` é o começo já ouvido, quando a pessoa interrompeu a resposta.

    O limiar acompanha o ruído do ambiente (3x o trecho mais silencioso dos
    últimos segundos), então ventilador ou ar-condicionado não contam como voz.
    """
    recent: deque[float] = deque(maxlen=int(3 * CHUNKS_PER_SECOND))
    preroll: deque[bytes] = deque(maxlen=int(0.5 * CHUNKS_PER_SECOND))
    frames = list(started or [])
    speech = MIN_SPEECH_CHUNKS if started else 0
    silence = waited = 0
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


class EchoGuard:
    """Separa a voz da pessoa da voz da Machina que vaza para o microfone.

    Aprende quanto da própria fala volta (quase nada no fone, muito na caixa de
    som) e só aceita o que estiver bem acima disso.
    """

    def __init__(self) -> None:
        self._leak: deque[float] = deque(maxlen=80)

    def is_person(self, level: float, playing: float, floor: float) -> bool:
        if len(self._leak) >= 10:
            leak = float(np.median(self._leak))
            if level > max(floor, 3 * leak * playing):
                return True
        if playing > 0.2:
            self._leak.append(level / playing)
        return False

    def relearn(self) -> None:
        self._leak.clear()


_echo = EchoGuard()


def _is_voice(pcm: bytes) -> bool:
    """Voz humana, e não tosse, teclado ou batida na mesa."""
    try:
        from faster_whisper.vad import VadOptions, get_speech_timestamps
    except ImportError:
        return True
    audio = np.frombuffer(pcm, dtype="int16").astype("float32") / 32768
    return bool(get_speech_timestamps(audio, VadOptions(min_speech_duration_ms=200)))


def hear_over(
    mic: Any,
    playing: Callable[[], float],
    still_playing: Callable[[], bool],
    threshold: float,
) -> Optional[list[bytes]]:
    """O começo da fala de quem interrompeu, ou ``None`` se a frase terminou."""
    heard: deque[bytes] = deque(maxlen=int(0.9 * CHUNKS_PER_SECOND))
    levels: deque[float] = deque(maxlen=int(3 * CHUNKS_PER_SECOND))
    hits: deque[bool] = deque(maxlen=8)
    while still_playing():
        if not flags.open_mic:
            mic.stop()  # mudo no meio da resposta: ela segue, sem ouvir
            time.sleep(0.05)
            continue
        data = bytes(mic.read(CHUNK)[0])
        level = _rms(data)
        heard.append(data)
        levels.append(level)
        floor = max(threshold, 3 * min(levels))
        hits.append(_echo.is_person(level, playing(), floor))
        if sum(hits) >= 5 and _is_voice(b"".join(heard)):
            return list(heard)
    return None


# ── Fala e transcrição ─────────────────────────────────────────────────────
def _play(result: Any, mic: Any) -> Optional[list[bytes]]:
    """Toca uma frase; devolve o começo da fala de quem interromper."""
    import sounddevice as sd

    from openjarvis.speech.voice_io import play_wav, speech_levels

    levels: list[float] = []
    try:
        levels = speech_levels(result.audio, LEVEL_STEP_MS)
        _post("speech", {"step_ms": LEVEL_STEP_MS, "levels": levels})
    except Exception as exc:  # noqa: BLE001 — sem as luzes, a fala segue
        logger.debug("Sem volume da fala para o avatar: %s", exc)
    rate = result.sample_rate or 24000
    if mic is None or not levels:
        play_wav(result.audio, rate)
        time.sleep(PAUSE_SECONDS)
        return None
    if flags.open_mic:
        mic.start()
    play_wav(result.audio, rate, wait=False)
    begin = time.monotonic()
    end = begin + len(levels) * LEVEL_STEP_MS / 1000 + PAUSE_SECONDS

    def playing() -> float:
        now = int((time.monotonic() - begin) * 1000 / LEVEL_STEP_MS)
        # o som chega ao microfone com atraso: vale o mais alto dos últimos 0,4 s
        return max(levels[max(0, now - 8) : now + 1], default=0.0)

    heard = hear_over(
        mic, playing, lambda: flags.live and time.monotonic() < end, _threshold()
    )
    if heard is None and flags.live:
        sd.wait()
    return heard


def _listen_to_interruption(started: list[bytes], mic: Any) -> str:
    stop_speaking()
    _post("speech", {"step_ms": LEVEL_STEP_MS, "levels": []})
    set_avatar_active(False)
    pcm = record_utterance(
        lambda: bytes(mic.read(CHUNK)[0]),
        lambda: flags.open_mic,
        threshold=_threshold(),
        started=started,
    )
    mic.stop()
    set_avatar_active(True)
    return transcribe_audio(_to_wav(pcm)) if pcm else ""


def _is_own_voice(said: str, sentence: str) -> bool:
    """O microfone pegou a própria resposta em vez de uma pessoa."""
    words = re.findall(r"\w+", said.lower())
    own = set(re.findall(r"\w+", sentence.lower()))
    return len(words) >= 3 and sum(w in own for w in words) >= 0.7 * len(words)


def speak_text(text: str, mic: Any = None) -> tuple[str, str]:
    """Fala frase por frase; com ``mic``, para se alguém falar por cima.

    Devolve o que chegou a ser dito e a fala de quem interrompeu (vazia quando
    ninguém interrompeu ou quando só pediram silêncio).
    """
    global _tts_cache
    from openjarvis.cli._voice_chat import _split_for_speech
    from openjarvis.core.config import load_config
    from openjarvis.speech._tts_discovery import (
        default_voice_for,
        get_tts_backend,
        voice_preferences,
    )

    preferred, voice, speed = voice_preferences(load_config())
    if _tts_cache is None:
        _tts_cache = get_tts_backend(preferred)
    if _tts_cache is None:
        report_error(
            "Ouvi você, mas não há voz instalada para responder. "
            "Rode: uv sync --inexact --extra voice"
        )
        return text, ""
    backend_id = getattr(_tts_cache, "backend_id", "")
    if backend_id != preferred:
        voice = default_voice_for(backend_id)
    sentences = _split_for_speech(text)
    false_alarms = 0
    pool = ThreadPoolExecutor(1)  # prepara a próxima frase enquanto fala esta

    def prepare(sentence: str) -> Any:
        return pool.submit(_tts_cache.synthesize, sentence, voice_id=voice, speed=speed)

    try:
        upcoming = prepare(sentences[0])
        for i, sentence in enumerate(sentences):
            result = upcoming.result()
            if i + 1 < len(sentences):
                upcoming = prepare(sentences[i + 1])
            # som alto que engana duas vezes: o resto da resposta segue sem ouvir
            while started := _play(result, mic if false_alarms < 2 else None):
                said = _listen_to_interruption(started, mic)
                if said and not _is_own_voice(said, sentence):
                    logger.info("Interrompida por: %s", said)
                    spoken = " ".join(sentences[: i + 1])
                    return spoken, "" if _STOP.fullmatch(said) else said
                if not flags.live:
                    break
                false_alarms += 1
                _echo.relearn()
            if mic is not None and not flags.live:
                return " ".join(sentences[: i + 1]), ""
    except Exception as exc:  # noqa: BLE001
        report_error(f"Não consegui falar a resposta: {exc}")
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
        if mic is not None:
            mic.stop()
    return text, ""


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


def load_history(history: list[dict[str, str]]) -> None:
    """Retoma as últimas mensagens salvas, inclusive de antes de desligar."""
    try:
        resp = requests.get(
            f"{MACHINA_API}/v1/live-chat",
            params={"last": HISTORY_MESSAGES},
            headers=_headers(),
            timeout=5,
        )
        resp.raise_for_status()
        saved = resp.json()["messages"]
        history[:] = [{"role": m["role"], "content": m["content"]} for m in saved]
    except (requests.RequestException, ValueError, LookupError) as exc:
        logger.warning("Sem as conversas salvas: %s", exc)


def save_turn(question: str, answer: str) -> None:
    now = int(time.time() * 1000)
    turn = [
        {"role": "user", "content": question, "timestamp": now},
        {"role": "assistant", "content": answer, "timestamp": now + 1},
    ]
    try:
        requests.post(
            f"{MACHINA_API}/v1/live-chat",
            json={"messages": turn},
            headers=_headers(),
            timeout=5,
        ).raise_for_status()
    except requests.RequestException as exc:
        report_error(f"Não consegui salvar a conversa: {exc}")


def ask_machina(history: list[dict[str, str]]) -> str:
    try:
        resp = requests.post(
            f"{MACHINA_API}/v1/chat/completions",
            json={
                "model": _server_model(),
                "messages": [{"role": "system", "content": VOICE_PROMPT}, *history],
                "stream": False,
                "ask_memory": False,  # o ao vivo memoriza sozinho (live_chat.py)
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


def handle_utterance(
    pcm: bytes, history: list[dict[str, str]], mic: Any = None
) -> None:
    """Transcreve, responde e fala. ``history`` é atualizado no lugar."""
    set_avatar_active(True)
    try:
        text = transcribe_audio(_to_wav(pcm))
        load_history(history)
        while text:
            logger.info("Você: %s", text)
            history.append({"role": "user", "content": text})
            answer = ask_machina(history)
            if not answer:
                history.pop()
                return
            logger.info("Machina: %s", answer)
            question = text
            spoken, text = speak_text(answer, mic)
            save_turn(question, spoken)
            # só o que a pessoa ouviu: ela pode perguntar do ponto em que cortou
            history.append({"role": "assistant", "content": spoken})
            del history[:-HISTORY_MESSAGES]
    finally:
        set_avatar_active(False)


def live_session(history: list[dict[str, str]]) -> None:
    """Mantém o microfone aberto até o mudo ou o fim do modo ao vivo."""
    # carrega o detector de voz agora, para a primeira interrupção não atrasar
    threading.Thread(target=_is_voice, args=(bytes(2 * CHUNK),), daemon=True).start()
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
                mic.stop()  # enquanto pensa, não acumula som
                set_avatar_listening(False)
                handle_utterance(pcm, history, mic)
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
