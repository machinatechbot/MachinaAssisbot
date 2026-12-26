"""Conversas do modo ao vivo, uma por dia, salvas no PC.

A voz e o CHAT leem e escrevem aqui: desligar o ao vivo não apaga nada, e o que
for escrito no CHAT nessas conversas também é lembrado pela voz.

A voz só relê as últimas mensagens; antes que saiam desse alcance, a memória
permanente guarda os pontos importantes delas.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from openjarvis.core.paths import get_config_dir
from openjarvis.security.file_utils import secure_write_json
from openjarvis.server.mail import _local_only

logger = logging.getLogger(__name__)

PREFIX = "ao-vivo-"
MEMORIZE_EVERY = 40  # igual ao que a voz relê: nada se perde no intervalo
_CHUNK_CHARS = 8000
_KEEP = 2000  # as mais antigas saem daqui, mas ficam no CHAT

_lock = threading.Lock()
_revision = 0


class LiveMessage(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex, max_length=64)
    chat: str = Field(
        default_factory=lambda: f"{PREFIX}{date.today()}",
        pattern=rf"^{PREFIX}\d{{4}}-\d\d-\d\d$",
    )
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=200_000)
    timestamp: int = Field(default_factory=lambda: int(time.time() * 1000))


class LiveMessages(BaseModel):
    messages: list[LiveMessage] = Field(max_length=20_000)


def _file():
    return get_config_dir() / "live_chat.json"


def _load() -> list[dict]:
    try:
        return json.loads(_file().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    except ValueError:
        logger.warning("live_chat.json ilegível; guardado como .bak")
        _file().replace(_file().with_suffix(".bak"))
        return []


def _save(messages: list[dict]) -> None:
    global _revision
    secure_write_json(_file(), messages[-_KEEP:])
    _revision += 1


def revision() -> int:
    """Muda a cada mensagem, para as telas saberem quando buscar."""
    return _revision


live_chat_router = APIRouter(
    prefix="/v1/live-chat", tags=["avatar"], dependencies=[Depends(_local_only)]
)


@live_chat_router.get("")
def get_messages(last: int = 0):
    with _lock:
        return {"messages": _load()[-last:]}


def _memorize(messages: list[dict], service) -> None:
    """Entrega à memória as mensagens novas, quando já são muitas."""
    new = [m for m in messages if not m.get("memorized")]
    if service is None or len(new) < MEMORIZE_EVERY:
        return
    # só o que a pessoa disse: a resposta pode repetir um e-mail de estranhos
    lines = [
        f"[{m['chat'].removeprefix(PREFIX)}] {m['content']}"
        for m in new
        if m["role"] == "user"
    ]
    text = "\n".join(lines)
    parts = [text[i : i + _CHUNK_CHARS] for i in range(0, len(text), _CHUNK_CHARS)]
    if all([service.submit(part) for part in parts]):
        for m in new:
            m["memorized"] = True


@live_chat_router.post("")
def add_messages(req: LiveMessages, request: Request):
    """Junta o que falta, sem repetir, e devolve tudo."""
    with _lock:
        messages = _load()
        known = {m["id"] for m in messages}
        new = [m.model_dump() for m in req.messages if m.id not in known]
        if new:
            messages = sorted(messages + new, key=lambda m: m["timestamp"])
            _memorize(messages, getattr(request.app.state, "memory_service", None))
            _save(messages)
        return {"messages": messages[-_KEEP:]}


@live_chat_router.delete("/{chat}")
def delete_chat(chat: str):
    with _lock:
        messages = _load()
        kept = [m for m in messages if m["chat"] != chat]
        if len(kept) < len(messages):
            _save(kept)
    return {"status": "ok"}
