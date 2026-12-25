"""Estado compartilhado do avatar da Machina.

Regra: avatar flutuante ligado (``live``) = microfone aberto, com opção de mudo;
desligado = só chat. O assistente de voz e as telas consultam
``GET /v1/avatar/state``.
"""

from __future__ import annotations

import threading

_lock = threading.Lock()
_state: dict[str, bool | str] = {
    "active": False,  # pensando ou falando
    "listening": False,  # microfone aberto neste instante
    "live": False,
    "muted": False,
    "voice_error": "",
}


def get_state() -> dict[str, bool | str]:
    with _lock:
        return {**_state, "status": "ok"}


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
    with _lock:
        _state.update(
            live=live, muted=False, active=False, listening=False, voice_error=""
        )


def is_active() -> bool:
    return bool(get_state()["active"])


def is_listening() -> bool:
    return bool(get_state()["listening"])
