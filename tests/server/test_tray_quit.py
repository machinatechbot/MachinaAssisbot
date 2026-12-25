"""O "Sair" da bandeja só pode encerrar o que é do Machina."""

from __future__ import annotations

import importlib
import sys
from unittest.mock import MagicMock


def test_quit_only_runs_the_stop_script(monkeypatch):
    monkeypatch.setitem(sys.modules, "pystray", MagicMock())  # exige tela no Linux
    tray = importlib.import_module("openjarvis.tray_icon")
    run = MagicMock()
    monkeypatch.setattr(tray.subprocess, "run", run)
    monkeypatch.setattr(tray, "set_live", MagicMock())
    icon = MagicMock()

    tray.on_quit(icon)

    assert run.call_args.args[0][-1] == str(tray.STOP_SCRIPT)
    assert tray.STOP_SCRIPT.is_file()
    icon.stop.assert_called_once()
