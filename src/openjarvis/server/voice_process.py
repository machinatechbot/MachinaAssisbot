"""Inicia o assistente de voz junto com o modo ao vivo e o encerra com o servidor."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from openjarvis.core.paths import get_config_dir

_SCRIPT = Path(__file__).resolve().parent.parent / "voice_assistant.py"
_process: subprocess.Popen | None = None


def _log_path() -> Path:
    return get_config_dir() / "voice_assistant.log"


def ensure_running() -> None:
    """Inicia o assistente se ainda não estiver rodando.

    Se outro já existir (aberto pelo ``Machina.bat``), o novo sai com código 0.
    """
    global _process
    if _process is not None and _process.poll() is None:
        return
    _log_path().parent.mkdir(parents=True, exist_ok=True)
    with open(_log_path(), "wb") as log:
        _process = subprocess.Popen(
            [sys.executable, str(_SCRIPT)],
            stdout=log,
            stderr=subprocess.STDOUT,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )


def crash_reason() -> str:
    """Última linha do log se o assistente morreu com erro; senão, vazio."""
    if _process is None or _process.poll() in (None, 0):
        return ""
    lines = _log_path().read_text(encoding="utf-8", errors="replace").split("\n")
    last = next((line.strip() for line in reversed(lines) if line.strip()), "")
    return f"O assistente de voz parou: {last or 'sem detalhes'}"


def stop() -> None:
    global _process
    if _process is not None and _process.poll() is None:
        _process.terminate()
    _process = None
