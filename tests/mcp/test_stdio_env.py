"""Env pass-through and command resolution for stdio MCP servers."""

from __future__ import annotations

import os
import subprocess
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


def test_stdio_reads_utf8_whatever_the_system_encoding(tmp_path):
    """No Windows o padrão não é UTF-8, e "Não" virava "NÃ£o"."""
    server = tmp_path / "server.py"
    server.write_text(
        "import sys\ninput()\n"
        """sys.stdout.buffer.write(b'{"jsonrpc":"2.0","id":1,"result":{"text":"N')\n"""
        """sys.stdout.buffer.write(b'\\xc3\\xa3o"}}\\n')\n"""
    )
    code = (
        "import sys\n"
        "from openjarvis.mcp.protocol import MCPRequest\n"
        "from openjarvis.mcp.transport import StdioTransport\n"
        "t = StdioTransport([sys.executable, sys.argv[1]], response_timeout=20)\n"
        "print(ascii(t.send(MCPRequest(method='x', id=1)).result['text']))\n"
        "t.close()\n"
    )
    env = {**os.environ, "LC_ALL": "C", "PYTHONUTF8": "0", "PYTHONCOERCECLOCALE": "0"}
    out = subprocess.run(
        [sys.executable, "-c", code, str(server)],
        env=env,
        capture_output=True,
        text=True,
    )
    assert out.stdout.strip() == ascii("Não"), out.stderr
