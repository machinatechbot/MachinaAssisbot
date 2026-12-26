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


def test_speech_rhythm_reaches_the_screens_and_ends_alone(client, monkeypatch):
    now = [100.0]
    monkeypatch.setattr(avatar_state.time, "monotonic", lambda: now[0])
    speech = {"step_ms": 50, "levels": [0.2, 1.0, 0.4]}
    client.post("/v1/avatar/speech", json=speech)
    now[0] += 0.06
    state = client.get("/v1/avatar/state").json()
    assert state["speech"]["levels"] == speech["levels"]
    assert 50 <= state["speech"]["age_ms"] <= 60
    now[0] += 0.1
    assert client.get("/v1/avatar/state").json()["speech"] is None
    client.post("/v1/avatar/speech", json=speech)
    client.post("/v1/avatar/live", json={"active": False})
    assert client.get("/v1/avatar/state").json()["speech"] is None


def test_speech_levels_follow_the_volume():
    import io

    sf = pytest.importorskip("soundfile")
    from openjarvis.speech.voice_io import speech_levels

    wav = io.BytesIO()
    tone = np.sin(np.arange(2400) / 5)
    data = np.concatenate([tone * 0.1, tone * 0.5, tone * 0])
    sf.write(wav, data, 24000, format="WAV")
    levels = speech_levels(wav.getvalue(), step_ms=100)
    assert levels == [pytest.approx(0.2, abs=0.02), 1.0, 0.0]


def test_memorizing_only_while_a_fact_is_processed(client):
    import threading

    from openjarvis.memory.service import MemoryService

    working, release = threading.Event(), threading.Event()

    def extract(*_):
        working.set()
        release.wait(5)
        return []

    service = MemoryService(object(), type("E", (), {"extract": extract})())
    client.app.state.memory_service = service
    assert client.get("/v1/avatar/state").json()["memorizing"] is False
    service.start()
    service.submit("meu nome é Ana")
    assert working.wait(5)
    assert client.get("/v1/avatar/state").json()["memorizing"] is True
    release.set()
    service.stop()
    assert client.get("/v1/avatar/state").json()["memorizing"] is False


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


@pytest.mark.parametrize(("status", "said"), [(200, "oi"), (501, "")])
def test_voice_uses_the_server_transcription(monkeypatch, status, said):
    from unittest.mock import MagicMock

    errors, post = [], MagicMock()
    post.return_value.status_code = status
    post.return_value.json.return_value = {"text": " oi "}
    monkeypatch.setattr(va.requests, "post", post)
    monkeypatch.setattr(va, "report_error", errors.append)
    assert va.transcribe_audio(b"wav") == said
    assert post.call_args.args[0].endswith("/v1/speech/transcribe")
    assert bool(errors) == (status == 501)


class _Mic:
    """Microfone falso: devolve blocos com o volume pedido."""

    def __init__(self, *levels):
        self.levels, self.left = list(levels), len(levels)

    def read(self, count):
        self.left -= 1
        data = np.full(count, self.levels[-self.left - 1], dtype="int16")
        return data.tobytes(), False

    def start(self):
        pass

    stop = start


def _hear(monkeypatch, *levels, voice=True):
    monkeypatch.setattr(va, "_echo", va.EchoGuard())
    monkeypatch.setattr(va, "_is_voice", lambda pcm: voice)
    monkeypatch.setattr(va.flags, "live", True)
    monkeypatch.setattr(va.flags, "muted", False)
    mic = _Mic(*levels)
    return va.hear_over(mic, lambda: 1.0, lambda: mic.left > 0, 20)


def test_talking_over_is_heard_but_own_echo_and_noises_are_not(monkeypatch):
    echo = [900, 1100] * 20  # caixa de som: a própria voz volta alta
    assert _hear(monkeypatch, *echo) is None
    assert _hear(monkeypatch, *echo, *[5000] * 8)
    assert _hear(monkeypatch, *echo, 9000, 9000, *echo) is None  # batida na mesa
    assert _hear(monkeypatch, *[30, 40] * 20, *[600] * 8)  # fone de ouvido
    assert _hear(monkeypatch, *echo, *[5000] * 8, voice=False) is None


def _speak(monkeypatch, interruptions, heard):
    """Fala três frases; ``interruptions`` diz em quais toques alguém corta."""
    from types import SimpleNamespace

    played, cuts = [], iter(interruptions)
    synth = SimpleNamespace(backend_id="x", synthesize=lambda text, **_: text)
    monkeypatch.setattr(va, "_tts_cache", synth)
    monkeypatch.setattr(va, "_listen_to_interruption", lambda *_: next(heard))
    monkeypatch.setattr(va.flags, "live", True)

    def play(result, mic):
        played.append((result, mic is not None))
        return [b"x"] if mic and next(cuts, False) else None

    monkeypatch.setattr(va, "_play", play)
    text = "Esta é a primeira frase. Aqui vem a segunda frase. E esta é a terceira."
    return va.speak_text(text, _Mic()), [p[0] for p in played], played


def test_interruption_stops_and_becomes_the_next_question(monkeypatch):
    said, played, _ = _speak(monkeypatch, [False, True], iter(["e amanhã?"]))
    assert said == (
        "Esta é a primeira frase. Aqui vem a segunda frase.",
        "e amanhã?",
    )
    assert len(played) == 2


def test_asking_for_silence_is_not_a_question(monkeypatch):
    assert _speak(monkeypatch, [True], iter(["Machina, pode parar."]))[0][1] == ""
    for text in ("Para!", "chega, por favor", "Silêncio."):
        assert va._STOP.fullmatch(text)
    for text in ("para a música", "pare o vídeo", "chega de verão?"):
        assert not va._STOP.fullmatch(text)


def test_false_alarm_repeats_the_sentence_and_then_stops_listening(monkeypatch):
    heard = iter(["", "esta é a primeira frase"])  # ruído e a própria voz
    (spoken, said), played, calls = _speak(monkeypatch, [True, True, True], heard)
    assert said == "" and spoken.endswith("terceira.")
    assert played.count("Esta é a primeira frase.") == 3
    assert [listening for _, listening in calls] == [True, True, False, False, False]
