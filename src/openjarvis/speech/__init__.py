"""Speech subsystem — speech-to-text and text-to-speech backends."""

from __future__ import annotations

import importlib
import logging
import os
from pathlib import Path

logger = logging.getLogger(__name__)


def _skip_hub_when_cached() -> None:
    """Dispensa o Hugging Face quando os modelos de voz já estão no disco.

    As bibliotecas consultam o site a cada carga; sem rota IPv6, isso atrasava
    a abertura em 3 minutos. Precisa rodar antes de importar huggingface_hub.
    """
    from openjarvis.core.config import load_config

    speech = load_config().speech
    home = os.environ.get("HF_HOME") or Path.home() / ".cache" / "huggingface"
    hub = Path(os.environ.get("HF_HUB_CACHE") or Path(home) / "hub")
    voices = {"pm_santa", "pm_alex", "pf_dora"}  # as do painel de voz
    if speech.tts_backend == "kokoro" and speech.voice_id:
        voices.add(speech.voice_id)
    kokoro = "models--hexgrad--Kokoro-82M/snapshots/*/"
    needed = [
        f"models--Systran--faster-whisper-{speech.model}/snapshots/*/model.bin",
        kokoro + "kokoro-v1_0.pth",
        *(f"{kokoro}voices/{voice}.pt" for voice in voices),
    ]
    if all(any(hub.glob(pattern)) for pattern in needed):
        os.environ.setdefault("HF_HUB_OFFLINE", "1")


try:
    _skip_hub_when_cached()
except Exception as _exc:  # noqa: BLE001 — sem isso a voz só fica mais lenta
    logger.debug("Não foi possível conferir os modelos de voz: %s", _exc)

# Optional STT backends — each registers itself via @SpeechRegistry.register()
for _mod in ("faster_whisper", "openai_whisper", "deepgram"):
    try:
        importlib.import_module(f".{_mod}", __name__)
    except ImportError as _exc:
        logger.debug("Optional STT backend %s not loaded: %s", _mod, _exc)

# Optional TTS backends — each registers itself via @TTSRegistry.register()
for _mod in (
    "cartesia_tts",
    "elevenlabs_tts",
    "kokoro_tts",
    "openai_tts",
    "voicestudio_tts",
):
    try:
        importlib.import_module(f".{_mod}", __name__)
    except ImportError as _exc:
        logger.debug("Optional TTS backend %s not loaded: %s", _mod, _exc)
