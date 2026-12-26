"""Cifra segredos com a conta do Windows (DPAPI).

O texto só abre neste PC e neste usuário: copiar o arquivo não revela a senha.
"""

from __future__ import annotations

import base64
import sys

_DPAPI, _PLAIN = "dpapi:", "plain:"


def _dpapi(data: bytes, function: str) -> bytes:
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [
            ("size", wintypes.DWORD),
            ("data", ctypes.POINTER(ctypes.c_char)),
        ]

    source = Blob(len(data), ctypes.create_string_buffer(data, len(data)))
    result = Blob()
    call = getattr(ctypes.windll.crypt32, function)
    no_prompt = 0x1
    if not call(
        ctypes.byref(source), None, None, None, None, no_prompt, ctypes.byref(result)
    ):
        raise ValueError("O Windows não conseguiu cifrar ou abrir a senha guardada")
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        free = ctypes.windll.kernel32.LocalFree
        free.argtypes = [ctypes.c_void_p]
        free(result.data)


def protect(secret: str) -> str:
    # shortcut: fora do Windows fica só a permissão do arquivo (0600), usar o
    # chaveiro do sistema se o Machina passar a rodar em macOS/Linux
    raw = secret.encode()
    if sys.platform != "win32":
        return _PLAIN + base64.b64encode(raw).decode()
    return _DPAPI + base64.b64encode(_dpapi(raw, "CryptProtectData")).decode()


def reveal(stored: str) -> str:
    if stored.startswith(_DPAPI):
        raw = base64.b64decode(stored[len(_DPAPI) :])
        return _dpapi(raw, "CryptUnprotectData").decode()
    return base64.b64decode(stored.removeprefix(_PLAIN)).decode()
