"""Estado compartilhado do avatar da Machina.

Regra: avatar flutuante ligado (``live``) = microfone aberto, com opção de mudo;
desligado = só chat. O assistente de voz e as telas consultam
``GET /v1/avatar/state``.
"""

from __future__ import annotations

import threading
import time

_lock = threading.Lock()
_speech: tuple[float, int, list[float]] | None = None  # início, passo (ms), volumes
_state: dict[str, bool | str] = {
    "active": False,  # pensando ou falando
    "listening": False,  # microfone aberto neste instante
    "live": False,
    "muted": False,
    "voice_error": "",
}
# pedido de mostrar notícias; ``seq`` muda a cada pedido (count 0 fecha)
_news = {"seq": 0, "count": 0, "topic": ""}
_mail_delete = 0  # muda a cada pedido de apagar e-mails; a lista fica em server/mail.py


def get_state() -> dict:
    with _lock:
        return {
            **_state,
            "speech": _speech_now(),
            "news": dict(_news),
            "mail_delete": _mail_delete,
            "status": "ok",
        }


def _speech_now() -> dict | None:
    """A fala em curso: volume a cada ``step_ms`` e há quanto tempo começou."""
    if _speech is None:
        return None
    started, step_ms, levels = _speech
    age_ms = int((time.monotonic() - started) * 1000)
    if age_ms >= step_ms * len(levels):
        return None
    return {"age_ms": age_ms, "step_ms": step_ms, "levels": levels}


def set_speech(step_ms: int, levels: list[float]) -> None:
    global _speech
    with _lock:
        _speech = (time.monotonic(), step_ms, levels)


def show_news(count: int, topic: str = "") -> None:
    with _lock:
        _news.update(seq=_news["seq"] + 1, count=count, topic=topic)


def ask_mail_delete() -> None:
    global _mail_delete
    with _lock:
        _mail_delete += 1


def set_active(active: bool) -> None:
    with _lock:
        _state["active"] = active


def set_listening(listening: bool) -> None:
    with _lock:
        _state["listening"] = listening


def set_muted(muted: bool) -> None:
    with _lock:
        _state["muted"] = muted


def set_voice_error(error: str) -> None:
    with _lock:
        _state["voice_error"] = error


def set_live(live: bool) -> None:
    """Ligar sempre começa com o microfone aberto e sem erros antigos."""
    global _speech
    with _lock:
        _speech = None
        _state.update(
            live=live, muted=False, active=False, listening=False, voice_error=""
        )


def is_active() -> bool:
    return bool(get_state()["active"])


def is_listening() -> bool:
    return bool(get_state()["listening"])
