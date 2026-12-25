"""Memória com licença: em conversa grande, o Machina pede antes de memorizar."""

from __future__ import annotations

import re
from collections.abc import Sequence

QUESTION = (
    "Nossa conversa já está bem grande, e preciso memorizar os pontos importantes "
    "para não perder nada. Posso memorizar?"
)
LONG_MESSAGES = 30
LONG_CHARS = 12_000  # ~3 mil tokens, de uma janela de 16 mil
_CHUNK_CHARS = 8_000

_YES = re.compile(
    r"^\W*(?:sim|pode|claro|ok|beleza|isso|manda|quero|com certeza"
    r"|por favor|vai|bora|yes)\b",
    re.IGNORECASE,
)
_NO = re.compile(r"\b(?:n[ãa]o|agora n|depois|no)\b", re.IGNORECASE)
_ORDER = re.compile(r"\bmemoriz(?:a|e|ar)\b(?!.*\?)", re.IGNORECASE | re.DOTALL)


def _turns(messages: Sequence) -> list:
    return [m for m in messages if m.role in ("user", "assistant") and m.content]


def _since_last_question(turns: list) -> list:
    asked = [i for i, m in enumerate(turns) if QUESTION in m.content]
    return turns[asked[-1] + 1 :] if asked else turns


def should_ask(messages: Sequence) -> bool:
    """Se a conversa cresceu muito desde o começo ou desde o último pedido."""
    recent = _since_last_question(_turns(messages))
    size = sum(len(m.content) for m in recent)
    return len(recent) >= LONG_MESSAGES or size >= LONG_CHARS


def approved_text(messages: Sequence) -> list[str]:
    """O que memorizar, em blocos; vazio se o usuário não autorizou agora."""
    turns = _turns(messages)
    if not turns or turns[-1].role != "user":
        return []
    answer, before = turns[-1].content, turns[:-1]
    if _NO.search(answer):
        return []
    accepted = before and QUESTION in before[-1].content and _YES.match(answer)
    if not accepted and not _ORDER.search(answer):
        return []
    if accepted:  # a pergunta fecha o trecho: vale o que veio antes dela
        text = before[-1].content.replace(QUESTION, "").strip()
        earlier = _since_last_question(before[:-1])
        lines = [f"{m.role}: {m.content}" for m in earlier] + [f"assistant: {text}"]
    else:
        lines = [f"{m.role}: {m.content}" for m in _since_last_question(turns)]
    joined = "\n".join(lines)
    return [joined[i : i + _CHUNK_CHARS] for i in range(0, len(joined), _CHUNK_CHARS)]
