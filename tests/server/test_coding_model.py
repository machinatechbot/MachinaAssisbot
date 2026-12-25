"""Conversa fica no modelo leve; código vai ao gateway ou ao modelo de código."""

from __future__ import annotations

from types import SimpleNamespace as M

import httpx
import pytest

from openjarvis.core.config import JarvisConfig
from openjarvis.core.types import Message, Role
from openjarvis.engine._discovery import _make_engine
from openjarvis.engine.ollama import OllamaEngine
from openjarvis.engine.openai_compat_engines import NineRouterEngine
from openjarvis.learning.routing.coding import coding_kind
from openjarvis.server.routes import _coding_model


def _user(text):
    return [M(role="user", content=text)]


@pytest.mark.parametrize(
    "text",
    [
        "Machina, cria um MCP para mim em Pyton e que abra Widgets na minha "
        "dashboard atual para ver as noticias",
        "Crie para mim um script que renomeia fotos",
        "faz um site para minha loja",
        "corrige esse bug",
        "refatore o código do meu app",
        "implementa essa função",
    ],
)
def test_build_requests(text):
    assert coding_kind(_user(text)) == "build"


@pytest.mark.parametrize(
    "text",
    [
        "Oi, tudo bem?",
        "quais as notícias de hoje?",
        "abre o Spotify",
        "crie um texto para o meu site",
        "faz um resumo do app da Uber",
        "monta um programa de treino",
        "cria um lembrete para amanhã",
    ],
)
def test_ordinary_requests_stay_out_of_the_gateway(text):
    assert coding_kind(_user(text)) != "build"


def test_follow_up_keeps_the_kind_while_the_last_answer_has_code():
    chat = [*_user("cria um script"), M(role="assistant", content="```py\n1\n```")]
    assert coding_kind([*chat, *_user("agora muda a cor")]) == "build"
    chat.append(M(role="assistant", content="De nada!"))
    assert coding_kind([*chat, *_user("que horas são?")]) is None


def test_model_choice_and_fallback():
    config = JarvisConfig()
    config.intelligence.model_code = "9b"
    config.engine.ninerouter.model = "combo"
    build, doubt = _user("cria um script"), _user("o que faz esse código?")
    up = M(list_models=lambda: ["4b", "9b", "combo"])
    down = M(list_models=lambda: ["4b", "9b"])
    bare = M(list_models=lambda: ["4b"])
    assert _coding_model(build, "4b", up, config) == ("combo", True)
    assert _coding_model(doubt, "4b", up, config) == ("9b", False)
    assert _coding_model(build, "4b", down, config) == ("9b", False)
    assert _coding_model(build, "4b", bare, config) == ("4b", False)
    assert _coding_model(_user("oi"), "4b", up, config) == ("4b", False)


def test_gateway_needs_key_and_lists_only_the_chosen_combo(respx_mock, monkeypatch):
    monkeypatch.delenv("NINEROUTER_API_KEY", raising=False)
    host = "http://127.0.0.1:20128"
    respx_mock.get(f"{host}/v1/models").mock(
        return_value=httpx.Response(200, json={"data": [{"id": "a"}, {"id": "b"}]})
    )
    assert NineRouterEngine(model="a").health() is False
    monkeypatch.setenv("NINEROUTER_API_KEY", "test-key")
    assert NineRouterEngine().health() is False
    engine = NineRouterEngine(model="a")
    assert engine.health() is True
    assert engine.list_models() == ["a"]
    assert NineRouterEngine(model="z").list_models() == []

    sent = respx_mock.post(f"{host}/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {}}]})
    )
    engine.generate([Message(role=Role.USER, content="x")], model="a", think=False)
    request = sent.calls.last.request
    assert b"think" not in request.content
    assert request.headers["authorization"] == "Bearer test-key"


def test_only_the_code_model_leaves_the_gpu(respx_mock):
    from openjarvis.core.registry import EngineRegistry

    EngineRegistry.register_value("ollama", OllamaEngine)
    config = JarvisConfig()
    config.intelligence.default_model = "4b"
    config.intelligence.model_code = "9b"
    engine = _make_engine("ollama", config)
    sent = respx_mock.post(f"{engine._host}/api/chat").mock(
        return_value=httpx.Response(200, json={"message": {"content": "ok"}})
    )
    for model, released in (("9b", True), ("4b", False)):
        engine.generate([Message(role=Role.USER, content="x")], model=model)
        assert (b"keep_alive" in sent.calls.last.request.content) is released
