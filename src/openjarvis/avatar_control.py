#!/usr/bin/env python3
"""
Avatar Control Script for Machina
Communicates with the Tauri app to control the 3D avatar window.
"""

import asyncio
import json
import sys
import time
import requests
from pathlib import Path

# Add project root to path
sys.path.insert(0, str(Path(__file__).parent.parent))

API_BASE = "http://127.0.0.1:5701"
AVATAR_API = f"{API_BASE}/v1/avatar"


def check_server():
    """Check if the API server is running."""
    try:
        r = requests.get(f"{API_BASE}/health", timeout=2)
        return r.status_code == 200
    except Exception:
        return False


def get_avatar_state():
    """Get current avatar state from server."""
    try:
        r = requests.get(f"{AVATAR_API}/state", timeout=2)
        if r.status_code == 200:
            return r.json()
    except Exception:
        pass
    return {"active": False, "listening": False, "status": "error"}


def set_avatar_active(active: bool):
    """Set avatar active state."""
    try:
        r = requests.post(f"{AVATAR_API}/active", json={"active": active}, timeout=2)
        return r.status_code == 200
    except Exception:
        return False


def set_avatar_listening(listening: bool):
    """Set avatar listening state."""
    try:
        r = requests.post(f"{AVATAR_API}/listening", json={"active": listening}, timeout=2)
        return r.status_code == 200
    except Exception:
        return False


def main():
    """Main entry point - keeps avatar window in sync with server state."""
    print("[Avatar Control] Iniciando controle do avatar...")

    # Wait for server to be ready
    for i in range(30):
        if check_server():
            print("[Avatar Control] Servidor API detectado")
            break
        time.sleep(1)
    else:
        print("[Avatar Control] ERRO: Servidor não respondeu a tempo")
        return 1

    last_state = None

    try:
        while True:
            state = get_avatar_state()

            if state != last_state:
                print(f"[Avatar Control] Estado: active={state.get('active')}, listening={state.get('listening')}")
                last_state = state

                # Here we could emit Tauri events if we had a direct connection
                # For now, the overlay.html polls the server directly

            time.sleep(1)

    except KeyboardInterrupt:
        print("\n[Avatar Control] Encerrando...")

    return 0


if __name__ == "__main__":
    sys.exit(main())