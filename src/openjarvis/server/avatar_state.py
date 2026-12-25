"""In-memory avatar state shared between server routes.

The voice assistant POSTs state changes; the floating avatar polls GET.
Ponytail: process-local only — upgrade to a WebSocket push or Redis if
the server ever becomes multi-process.
"""

from __future__ import annotations

import threading

_active = False
_listening = False
# "Modo ao vivo": ligado pelo tray/avatar flutuante. Enquanto estiver ligado,
# o assistente de voz nao derruba active/listening ao fim de cada comando.
_live = False
# Continuar ouvindo mesmo com o avatar escondido (padrao: sim).
_keep_listening = True
_lock = threading.Lock()


def set_active(active: bool) -> None:
    global _active
    with _lock:
        _active = active


def is_active() -> bool:
    with _lock:
        return _active


def set_listening(listening: bool) -> None:
    global _listening
    with _lock:
        _listening = listening


def is_listening() -> bool:
    with _lock:
        return _listening


def set_live(live: bool) -> None:
    global _live
    with _lock:
        _live = live


def is_live() -> bool:
    with _lock:
        return _live


def set_keep_listening(keep: bool) -> None:
    global _keep_listening
    with _lock:
        _keep_listening = keep


def is_keep_listening() -> bool:
    with _lock:
        return _keep_listening


def get_state() -> dict:
    with _lock:
        return {
            "active": _active,
            "listening": _listening,
            "live": _live,
            "keep_listening": _keep_listening,
            "status": "ok",
        }
