"""Com os modelos de voz no disco, nada consulta o Hugging Face."""

from __future__ import annotations

import os

import openjarvis.speech as speech
from openjarvis.core.config import JarvisConfig


def test_offline_only_when_everything_is_cached(monkeypatch, tmp_path):
    config = JarvisConfig()
    config.speech.voice_id = "pm_santa"
    monkeypatch.setattr("openjarvis.core.config.load_config", lambda: config)
    monkeypatch.setenv("HF_HUB_CACHE", str(tmp_path))
    monkeypatch.setenv("HF_HUB_OFFLINE", "x")  # restaurado no fim do teste
    monkeypatch.delenv("HF_HUB_OFFLINE")

    kokoro = tmp_path / "models--hexgrad--Kokoro-82M/snapshots/a"
    whisper = tmp_path / "models--Systran--faster-whisper-base/snapshots/b"
    (kokoro / "voices").mkdir(parents=True)
    whisper.mkdir(parents=True)
    (kokoro / "kokoro-v1_0.pth").touch()
    (whisper / "model.bin").touch()
    for voice in ("pm_santa", "pm_alex"):
        (kokoro / f"voices/{voice}.pt").touch()
    speech._skip_hub_when_cached()
    assert "HF_HUB_OFFLINE" not in os.environ  # falta a pf_dora

    (kokoro / "voices/pf_dora.pt").touch()
    speech._skip_hub_when_cached()
    assert os.environ["HF_HUB_OFFLINE"] == "1"
