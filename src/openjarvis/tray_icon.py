#!/usr/bin/env python3
"""System tray icon for Machina - shows module status and allows quick actions."""

import os
import signal
import sys
import threading
import time
import webbrowser
from pathlib import Path

import psutil
import requests
from PIL import Image, ImageDraw
from pystray import Icon, Menu, MenuItem

# Add workspace to path
sys.path.insert(0, str(Path(__file__).parent.parent))

from openjarvis.core.config import load_config


def avatar_state() -> dict:
    """O estado vive no processo do servidor, não neste."""
    try:
        return requests.get("http://127.0.0.1:5701/v1/avatar/state", timeout=1).json()
    except (requests.RequestException, ValueError):
        return {}


def is_live() -> bool:
    return bool(avatar_state().get("live"))


def set_live(live: bool) -> None:
    try:
        requests.post(
            "http://127.0.0.1:5701/v1/avatar/live", json={"active": live}, timeout=3
        )
    except requests.RequestException:
        pass


def create_image(width=64, height=64, color_active="#4CAF50", color_inactive="#F44336"):
    """Create a colored circle with model initial as tray icon."""
    img = Image.new("RGB", (width, height), color_inactive)
    draw = ImageDraw.Draw(img)
    margin = 8
    # Draw circle background
    draw.ellipse(
        [margin, margin, width - margin, height - margin],
        fill=color_active,
        outline="#212121",
        width=2,
    )
    # Draw model initial (first letter)
    try:
        cfg = load_config()
        model = getattr(cfg.intelligence, "default_model", "qwen3.5:9b")
        initial = model.split("/")[-1][0].upper() if model else "M"
    except Exception:
        initial = "M"
    # Center text
    text_bbox = draw.textbbox((0, 0), initial)
    text_width = text_bbox[2] - text_bbox[0]
    text_height = text_bbox[3] - text_bbox[1]
    x = (width - text_width) / 2
    y = (height - text_height) / 2
    draw.text((x, y), initial, fill="#FFFFFF")
    return img


def get_module_status():
    """Check status of all Machina modules."""
    status = {}

    # Ollama
    try:
        r = requests.get("http://localhost:11434/api/tags", timeout=1)
        status["ollama"] = r.status_code == 200
    except Exception:
        status["ollama"] = False

    # Server
    try:
        r = requests.get("http://localhost:5701/health", timeout=1)
        status["server"] = r.status_code == 200
    except Exception:
        status["server"] = False

    # GUI
    try:
        r = requests.get("http://localhost:5701/", timeout=1)
        status["gui"] = r.status_code == 200
    except Exception:
        status["gui"] = False

    # Voice
    try:
        status["voice"] = is_live()
    except Exception:
        status["voice"] = False

    return status


def get_tooltip(status):
    """Generate tooltip text showing module status."""
    parts = []

    # Model info
    try:
        cfg = load_config()
        model = getattr(cfg.intelligence, "default_model", "qwen3.5:9b")
        tokens = getattr(cfg.intelligence, "max_tokens", 512)
        parts.append(f"Modelo: {model.split('/')[-1]}")
        parts.append(f"Max tokens: {tokens}")
    except Exception:
        parts.append("Modelo: --")

    # Module status indicators
    for key in ["ollama", "server", "gui", "voice"]:
        ok = status.get(key, False)
        parts.append(f"[{'OK' if ok else 'OFF'}] {key.upper()}")

    # Voice specific
    try:
        voice_active = is_live()
        parts.append(f"Voz: {'Ativa' if voice_active else 'Inativa'}")
    except Exception:
        parts.append("Voz: --")

    return " | ".join(parts)


def _kill_machina_processes() -> None:
    """Encerra todos os processos do Machina (servidor, backend, desktop)."""
    targets = ("machina-desktop", "uv", "python", "ollama")
    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            name = (proc.info.get("name") or "").lower()
            cmdline = " ".join(proc.info.get("cmdline") or []).lower()
            if any(t in name or t in cmdline for t in targets):
                proc.kill()
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue


def on_quit(icon, _item=None):
    """Clean up and quit all processes."""
    try:
        set_live(False)
    except Exception:
        pass
    _kill_machina_processes()
    icon.stop()


def main():
    """Main tray icon loop - shows module status."""
    status = get_module_status()
    icon_img = create_image()

    def build_menu(current_status):
        module_names = {
            "ollama": "Ollama",
            "server": "Servidor",
            "gui": "GUI",
            "voice": "Voz",
        }
        items = []
        for key, name in module_names.items():
            ok = current_status.get(key, False)
            items.append(
                MenuItem(
                    f"{name}: {'✓ Ativo' if ok else '✗ Inativo'}", None, enabled=False
                )
            )
        items.extend(
            [
                Menu.SEPARATOR,
                MenuItem(
                    "Abrir GUI", lambda *_: webbrowser.open("http://localhost:5701/")
                ),
                MenuItem(
                    "Abrir Chat",
                    lambda *_: webbrowser.open("http://localhost:5701/chat"),
                ),
                MenuItem("Ativar/Desativar Voz", lambda *_: set_live(not is_live())),
                Menu.SEPARATOR,
                MenuItem("Sair", lambda icon, *_: on_quit(icon)),
            ]
        )
        return Menu(*items)

    icon = Icon(
        "Machina",
        icon_img,
        f"Machina Assistant\n{get_tooltip(status)}",
        build_menu(status),
    )

    def update_status():
        while True:
            time.sleep(15)
            try:
                new_status = get_module_status()
                icon.title = f"Machina Assistant\n{get_tooltip(new_status)}"
                icon.menu = build_menu(new_status)
            except Exception as e:
                print(f"Tray status update error: {e}")

    threading.Thread(target=update_status, daemon=True).start()
    icon.run()


if __name__ == "__main__":
    main()
