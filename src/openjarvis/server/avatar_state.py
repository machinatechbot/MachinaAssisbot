"""In-memory avatar state shared between server routes.

The voice assistant POSTs state changes; the floating avatar polls GET.
Ponytail: process-local only — upgrade to a WebSocket push or Redis if
the server ever becomes multi-process.
"""

from __future__ import annotations

import threading

_active = False
_listening = False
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


def get_state() -> dict:
    with _lock:
        return {"active": _active, "listening": _listening, "status": "ok"}
