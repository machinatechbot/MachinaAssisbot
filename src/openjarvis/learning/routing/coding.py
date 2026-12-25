"""Reconhece pedidos de programação, para levá-los a um modelo melhor nisso."""

from __future__ import annotations

import re
from collections.abc import Sequence

from openjarvis.learning.routing.complexity import score_complexity

_ARTIFACT = (
    r"(?:mcp|api|scripts?|c[óo]digo|code|programa(?!\s+de\b)|program|apps?|aplicativo"
    r"|web\s*site|site|landing\s+page|widgets?|dashboard|bot|plugin|extens[ãa]o|extension"
    r"|fun[çc][ãa]o|function|classe|class|component[e]?|m[óo]dulo|module|endpoint"
    r"|servidor|server|crud|regex|query|sql|html|css|testes?\s+unit[áa]rios?|bug)\b"
)
_NEW = r"(?:(?:uma?|an?|new|nov[oa]|simple|simples|pequen[oa]|me|mim|pra|para|for)\s+)*"
_ANY = r"(?:(?:uma?|[oa]s?|the|this|est[ea]|ess[ea]|d[eo]|meu|minha|my)\s+)*"
_BUILD = re.compile(
    r"\b(?:cri(?:a|e|ar)|fa(?:z|ça|zer)|ger(?:a|e|ar)|escrev(?:a|e|er)|mont(?:a|e|ar)"
    r"|desenvolv(?:a|e|er)|constr(?:ói|oi|ua|uir)|create|build|write|make|develop)\s+"
    + _NEW
    + _ARTIFACT
    + r"|\b(?:corrij\w*|corrig\w*|consert\w*|refator\w*|implement\w*|program(?:e|ar)"
    r"|fix|refactor|debug\w*)\s+" + _ANY + _ARTIFACT,
    re.IGNORECASE,
)


def coding_kind(messages: Sequence) -> str | None:
    """``"build"`` (criar/corrigir), ``"code"`` (dúvida de código) ou ``None``.

    Enquanto a última resposta trouxer código, a conversa continua no mesmo
    tipo: "agora muda a cor" depende do modelo que escreveu o código.
    """
    asked = [m.content for m in messages if m.role == "user" and m.content]
    replies = [m.content for m in messages if m.role == "assistant" and m.content]
    if not replies or "```" not in replies[-1]:
        asked = asked[-1:]
    for text in reversed(asked):
        if _BUILD.search(text):
            return "build"
        if score_complexity(text).signals["has_code"]:
            return "code"
    return None
