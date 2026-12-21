"""VoiceStudio text-to-speech backend."""

from __future__ import annotations

import os
from typing import List

import httpx

from openjarvis.core.registry import TTSRegistry
from openjarvis.speech.tts import TTSBackend, TTSResult

_DEFAULT_HOST = "http://127.0.0.1:3900"
_DEFAULT_VOICE_ID = "default"


@TTSRegistry.register("voicestudio")
class VoiceStudioTTSBackend(TTSBackend):
    """Local VoiceStudio synthesis through its ElevenLabs-compatible API."""

    backend_id = "voicestudio"

    def __init__(
        self,
        *,
        host: str = "",
        api_key: str = "",
        model: str = "eleven_multilingual_v2",
    ) -> None:
        configured_host = host or os.environ.get("VOICESTUDIO_HOST", _DEFAULT_HOST)
        self._host = configured_host.rstrip("/")
        self._api_key = api_key or os.environ.get("VOICESTUDIO_API_KEY", "")
        self._model = model

    def synthesize(
        self,
        text: str,
        *,
        voice_id: str = _DEFAULT_VOICE_ID,
        speed: float = 1.0,
        output_format: str = "wav",
    ) -> TTSResult:
        voice_id = voice_id or _DEFAULT_VOICE_ID
        output_format = output_format if output_format in {"wav", "mp3"} else "wav"
        api_format = "wav_24000" if output_format == "wav" else "mp3_44100_128"
        headers = {}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        response = httpx.post(
            f"{self._host}/elevenlabs/v1/text-to-speech/{voice_id}",
            params={"output_format": api_format},
            json={
                "text": text,
                "model_id": self._model,
                "voice_settings": {"speed": speed},
            },
            headers=headers,
            timeout=180.0,
        )
        response.raise_for_status()

        return TTSResult(
            audio=response.content,
            format=output_format,
            voice_id=voice_id,
            sample_rate=24000 if output_format == "wav" else 44100,
            metadata={"backend": "voicestudio", "model": self._model},
        )

    def available_voices(self) -> List[str]:
        return [_DEFAULT_VOICE_ID]

    def health(self) -> bool:
        try:
            response = httpx.get(f"{self._host}/health", timeout=2.0)
            return response.status_code == 200
        except httpx.HTTPError:
            return False


__all__ = ["VoiceStudioTTSBackend"]
