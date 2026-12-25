"""Regra do avatar: ligado = ouvindo (com mudo); desligado = só chat."""

from __future__ import annotations

import subprocess
import sys

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from openjarvis import voice_assistant as va
from openjarvis.server import avatar_state, voice_process
from openjarvis.server.api_routes import avatar_router
from openjarvis.server.system_routes import system_router


@pytest.fixture
def client(monkeypatch):
    started = []
    monkeypatch.setattr(voice_process, "ensure_running", lambda: started.append(1))
    monkeypatch.setattr(voice_process, "_process", None)
    avatar_state.set_live(False)
    app = FastAPI()
    app.include_router(avatar_router)
    app.include_router(system_router)
    test_client = TestClient(app)
    test_client.started = started
    yield test_client
    avatar_state.set_live(False)


def test_live_starts_voice_and_off_closes_everything(client):
    state = client.post("/v1/avatar/live", json={"active": True}).json()
    assert client.started == [1]
    assert state["live"] and not state["muted"]
    client.post("/v1/avatar/muted", json={"active": True})
    client.post("/v1/avatar/listening", json={"active": True})
    assert client.get("/v1/avatar/state").json()["muted"]

    state = client.post("/v1/avatar/live", json={"active": False}).json()
    assert client.started == [1]
    assert not (state["live"] or state["muted"] or state["listening"])


def test_dead_assistant_is_reported(client, monkeypatch, tmp_path):
    dead = subprocess.Popen([sys.executable, "-c", "raise SystemExit(3)"])
    dead.wait()
    (tmp_path / "log").write_text("Traceback\nModuleNotFoundError: sounddevice\n")
    monkeypatch.setattr(voice_process, "_log_path", lambda: tmp_path / "log")
    client.post("/v1/avatar/live", json={"active": True})
    monkeypatch.setattr(voice_process, "_process", dead)
    assert "sounddevice" in client.get("/v1/avatar/state").json()["voice_error"]


def test_telemetry_is_real(client):
    body = client.get("/v1/system/telemetry").json()
    assert body["ram_total_gb"] >= body["ram_used_gb"] > 0
    assert body["threads"] > 0
    assert "cpu_temp_c" in body


def _chunks(*parts):
    """``(amplitude, blocos)`` -> leitor de microfone falso."""
    rng = np.random.default_rng(0)
    data = [
        (rng.normal(0, 1, va.CHUNK) * amp).astype("int16").tobytes()
        for amp, count in parts
        for _ in range(count)
    ]
    it = iter(data)
    return lambda: next(it), lambda: it.__length_hint__() > 0


def test_records_speech_over_background_noise():
    pcm = va.record_utterance(*_chunks((200, 40), (4000, 30), (200, 60)), threshold=20)
    blocks = len(pcm) / (va.CHUNK * 2)
    assert 30 < blocks < 65  # a fala, a pré-gravação e a pausa final


def test_steady_noise_and_clicks_are_not_speech():
    assert (
        va.record_utterance(*_chunks((900, 100), (6000, 2), (900, 100)), threshold=20)
        is None
    )


def test_mute_discards_the_recording():
    read, _ = _chunks((200, 10), (4000, 100))
    answers = iter([True] * 50 + [False])
    assert va.record_utterance(read, lambda: next(answers), threshold=20) is None
