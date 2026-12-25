"""Pergunta no fim da resposta, e só o "sim" chega ao serviço de memória."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from openjarvis.agents._stubs import AgentResult  # noqa: E402
from openjarvis.core.config import JarvisConfig  # noqa: E402
from openjarvis.memory.consent import QUESTION  # noqa: E402
from openjarvis.server.app import create_app  # noqa: E402


@pytest.mark.parametrize("stream", [False, True])
def test_long_chat_asks_then_yes_memorizes(stream):
    config = JarvisConfig()
    config.agent.context_from_memory = False
    config.memory.ask_first = True
    config.traces.enabled = False
    engine, agent, memory = MagicMock(), MagicMock(), MagicMock()
    engine.list_models.return_value = ["m"]
    agent.agent_id = "mock"
    agent.run.return_value = AgentResult(content="Certo.", turns=1)
    app = create_app(engine, "m", agent=agent, config=config, memory_service=memory)
    client = TestClient(app)

    def ask(messages):
        body = {"model": "m", "messages": messages, "stream": stream}
        reply = client.post("/v1/chat/completions", json=body)
        return reply.content.decode("utf-8")

    chat = [
        {"role": "assistant" if i % 2 else "user", "content": f"fala {i}"}
        for i in range(31)
    ]
    assert QUESTION not in ask(chat[:3])
    assert QUESTION in ask(chat)
    memory.submit.assert_not_called()

    chat.append({"role": "assistant", "content": f"Certo.\n\n{QUESTION}"})
    assert QUESTION not in ask([*chat, {"role": "user", "content": "não"}])
    memory.submit.assert_not_called()
    assert QUESTION not in ask([*chat, {"role": "user", "content": "sim"}])
    assert "fala 0" in memory.submit.call_args.args[0]
