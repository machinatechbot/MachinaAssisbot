"""Env pass-through and command resolution for stdio MCP servers."""

from __future__ import annotations

import sys
import textwrap

from openjarvis.mcp.transport import StdioTransport, resolve_stdio_command


def test_resolve_command_keeps_args_on_posix():
    argv = resolve_stdio_command("npx", ["-y", "pkg", 5])
    assert argv[1:] == ["-y", "pkg", "5"]
    if sys.platform != "win32":
        assert argv[0] == "npx"


def test_stdio_transport_passes_env(tmp_path):
    from openjarvis.mcp.protocol import MCPRequest

    script = tmp_path / "echo_env.py"
    script.write_text(
        textwrap.dedent(
            """
            import json, os, sys
            line = sys.stdin.readline()
            req = json.loads(line)
            sys.stdout.write(json.dumps({
                "jsonrpc": "2.0", "id": req["id"],
                "result": {"value": os.environ.get("MACHINA_TEST_VAR")},
            }) + "\\n")
            sys.stdout.flush()
            """
        )
    )
    transport = StdioTransport(
        [sys.executable, str(script)], env={"MACHINA_TEST_VAR": "ok"}
    )
    try:
        resp = transport.send(MCPRequest(method="ping", id=1))
        assert resp.result["value"] == "ok"
    finally:
        transport.close()
