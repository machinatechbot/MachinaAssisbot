"""O Machina só memoriza conversa grande e com o "sim" do usuário."""

from __future__ import annotations

from types import SimpleNamespace as M

import pytest

from openjarvis.memory.consent import QUESTION, approved_text, should_ask


def _chat(*texts):
    return [
        M(role="assistant" if i % 2 else "user", content=t) for i, t in enumerate(texts)
    ]


def test_asks_only_when_long_and_not_again_right_after():
    assert not should_ask(_chat("oi", "olá", "tudo bem?"))
    long = _chat(*["texto"] * 31)
    assert should_ask(long)
    assert should_ask(_chat("x" * 12_000))
    asked = [*long, M(role="assistant", content=f"Certo.\n\n{QUESTION}")]
    assert not should_ask([*asked, M(role="user", content="não")])
    assert should_ask([*asked, *_chat(*["mais"] * 31)])


@pytest.mark.parametrize("answer", ["Sim", "pode sim!", "ok", "Claro, memoriza"])
def test_yes_memorizes_what_came_before(answer):
    chat = _chat("gosto de café", f"Boa escolha.\n\n{QUESTION}", answer)
    (text,) = approved_text(chat)
    assert "gosto de café" in text and "Boa escolha." in text
    assert QUESTION not in text


@pytest.mark.parametrize("answer", ["não", "Agora não", "pode não", "que horas são?"])
def test_anything_else_memorizes_nothing(answer):
    assert approved_text(_chat("gosto de café", QUESTION, answer)) == []


def test_plain_yes_needs_the_question_but_a_direct_order_does_not():
    assert approved_text(_chat("gosto de café", "Quer açúcar?", "sim")) == []
    order = _chat("gosto de café", "Boa.", "memoriza isso")
    assert "gosto de café" in approved_text(order)[0]


def test_long_text_is_split():
    chat = _chat("a" * 20_000, QUESTION, "sim")
    assert len(approved_text(chat)) == 3
