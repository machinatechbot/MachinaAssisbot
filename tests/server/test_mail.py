"""Caixa de entrada com várias contas, contra um IMAP de mentira."""

from __future__ import annotations

import imaplib
import sys

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from openjarvis.connectors.gmail_imap import GmailIMAPConnector
from openjarvis.connectors.imap import IMAPConnector
from openjarvis.core.types import ToolCall, ToolResult
from openjarvis.security import os_secret
from openjarvis.server import avatar_state, mail
from openjarvis.tools._stubs import ToolExecutor
from openjarvis.tools.mail_tools import DeleteMailTool, ListMailTool, ReadMailTool
from openjarvis.tools.world_tools import ShowNewsTool

PASSWORD = "segredo-de-teste"
RAW = (
    "From: =?utf-8?q?Jo=C3=A3o?= <joao@x.com>\r\nTo: eu@a.com\r\n"
    "Subject: =?utf-8?q?Reuni=C3=A3o?=\r\n"
    "Content-Type: text/html; charset=utf-8\r\n\r\n"
    "<style>p{}</style><p>Olá &amp; até</p><script>alert(1)</script><p>tchau</p>"
).encode()


class FakeImap:
    """Responde como um servidor; ``log`` guarda o que alteraria a caixa."""

    log: list = []
    can = b"IMAP4REV1 MOVE UIDPLUS"
    folders = [
        rb'(\HasNoChildren) "/" "INBOX"',
        rb'(\HasNoChildren \Trash) "/" "[Gmail]/Lixeira"',
    ]
    _openjarvis_uidvalidity = "77"

    def __init__(self, hour: int = 9):
        self.hour = hour
        self.untagged_responses = {"EXISTS": [b"2"]}

    def fetch(self, span, what):
        assert "PEEK" in what
        head = RAW.split(b"Content-Type")[0]
        when = f'INTERNALDATE "25-Dec-2026 {self.hour:02}:00:00 +0000"'.encode()
        return "OK", [
            (b"1 (UID 7 FLAGS (\\Seen) " + when + b" BODY[] {9}", head),
            b")",
            # marcas depois do cabeçalho, como alguns servidores fazem
            (b"2 (UID 8 " + when + b" BODY[] {9}", head),
            b" FLAGS ())",
        ]

    def uid(self, command, *args):
        if command == "SEARCH":
            return "OK", [b"8"]
        if command != "FETCH":
            self.log.append((command, *args))
            return "OK", [b""]
        assert "PEEK" in args[1]
        return "OK", [(b"1 (UID 7 BODY[]<0> {9}", RAW), b")"]

    def list(self):
        return "OK", self.folders

    def capability(self):
        return "OK", [self.can]

    def select(self, mailbox):
        return "OK", [b"2"]

    def logout(self):
        pass


@pytest.fixture
def client(monkeypatch, tmp_path):
    mail._cache.clear()
    mail._tokens.clear()
    mail._ms_flow.clear()
    monkeypatch.setattr(FakeImap, "log", [])
    monkeypatch.setattr(mail, "get_config_dir", lambda: tmp_path)
    empty = str(tmp_path / "nenhuma.json")
    monkeypatch.setattr(
        mail, "GmailIMAPConnector", lambda: GmailIMAPConnector("", "", empty)
    )

    class Connector(IMAPConnector):
        def __init__(self):
            super().__init__("", "", empty)

        def _open_authenticated_imap(self, email, password, host, port, security):
            if password != PASSWORD:
                raise imaplib.IMAP4.error(f"LOGIN {email} {password} failed")
            if email.startswith("caiu"):
                raise TimeoutError("timed out")
            return FakeImap(hour=9 if email.startswith("a") else 15)

    monkeypatch.setattr(mail, "IMAPConnector", Connector)
    app = FastAPI()
    app.include_router(mail.mail_router)
    return TestClient(app, base_url="http://127.0.0.1:5701")


def _add(client, email, password=PASSWORD):
    return client.post("/v1/mail/accounts", json={"email": email, "password": password})


def test_merges_every_account_newest_first(client):
    assert client.get("/v1/mail").json()["messages"] == []
    assert _add(client, "a@um.com").status_code == 200
    assert _add(client, "b@dois.com").status_code == 200
    body = client.get("/v1/mail").json()
    assert [a["email"] for a in body["accounts"]] == ["a@um.com", "b@dois.com"]
    ids = [a["id"] for a in body["accounts"]]
    assert [m["account"] for m in body["messages"]] == [ids[1]] * 2 + [ids[0]] * 2
    first = body["messages"][0]
    assert (first["from"], first["subject"]) == ("João", "Reunião")
    assert {m["uid"]: m["unread"] for m in body["messages"]} == {7: False, 8: True}


def test_password_is_checked_ciphered_and_never_returned(client, tmp_path, monkeypatch):
    refused = _add(client, "a@um.com", "errada-123")
    assert refused.status_code == 400 and "errada-123" not in refused.text
    assert not (tmp_path / "mail_accounts.json").exists()

    monkeypatch.setattr(mail, "protect", lambda s: "cifrada")
    assert PASSWORD not in _add(client, "a@um.com").text
    saved = (tmp_path / "mail_accounts.json").read_text()
    assert PASSWORD not in saved and "cifrada" in saved
    assert _add(client, "A@um.com").status_code == 409


def test_one_broken_account_does_not_hide_the_others(client):
    _add(client, "a@um.com")
    box = mail._saved()[0]
    mail.save_tokens(
        mail._file(), {"accounts": [box, {**box, "id": "x", "email": "caiu@y.com"}]}
    )
    body = client.get("/v1/mail").json()
    assert len(body["messages"]) == 2
    assert [bool(a["error"]) for a in body["accounts"]] == [False, True]


def test_reads_html_as_plain_text_and_forgets_account(client):
    _add(client, "a@um.com")
    account = client.get("/v1/mail").json()["accounts"][0]["id"]
    message = client.get(f"/v1/mail/{account}/7").json()
    assert message["text"].split() == ["Olá", "&", "até", "tchau"]
    assert client.delete(f"/v1/mail/accounts/{account}").status_code == 200
    assert client.get("/v1/mail").json()["accounts"] == []
    assert client.get(f"/v1/mail/{account}/7").status_code == 404


def test_other_hostnames_cannot_read_mail(client):
    assert client.get("/v1/mail", headers={"host": "site.ruim.com"}).status_code == 403


def test_microsoft_refusal_explains_why(client):
    assert "Microsoft" in _add(client, "a@hotmail.com", "x").json()["detail"]


def test_secret_round_trip():
    stored = os_secret.protect("çé 123")
    assert "123" not in stored and os_secret.reveal(stored) == "çé 123"
    assert stored.startswith("dpapi:") == (sys.platform == "win32")


def _refs(client):
    return [
        {k: m[k] for k in ("account", "uid", "box")}
        for m in client.get("/v1/mail").json()["messages"]
    ]


def test_delete_moves_only_the_chosen_to_trash(client, monkeypatch):
    _add(client, "a@um.com")
    ref = _refs(client)[0]
    assert client.post("/v1/mail/delete", json={"messages": [ref]}).status_code == 200
    assert FakeImap.log == [("MOVE", str(ref["uid"]), '"[Gmail]/Lixeira"')]

    # sem MOVE nem UIDPLUS: copia e marca, sem expurgar o que é dos outros
    FakeImap.log.clear()
    monkeypatch.setattr(FakeImap, "can", b"IMAP4REV1")
    client.post("/v1/mail/delete", json={"messages": [ref]})
    assert [c[0] for c in FakeImap.log] == ["COPY", "STORE"]


def test_delete_refuses_when_unsure(client, monkeypatch):
    _add(client, "a@um.com")
    ref = _refs(client)[0]
    old = client.post("/v1/mail/delete", json={"messages": [{**ref, "box": "1"}]})
    assert old.status_code == 502 and "mudou" in old.json()["detail"]
    monkeypatch.setattr(FakeImap, "folders", [b'() "/" "INBOX"'])
    lost = client.post("/v1/mail/delete", json={"messages": [ref]})
    assert "lixeira" in lost.json()["detail"]
    assert FakeImap.log == []


def test_assistant_reads_but_only_asks_to_delete(client):
    _add(client, "a@um.com")
    assert "1. " in ListMailTool().execute().content
    assert "tchau" in ReadMailTool().execute(numero=1).content
    before = avatar_state.get_state()["mail_delete"]
    assert "AINDA NÃO" in DeleteMailTool().execute(numeros=[1]).content
    assert avatar_state.get_state()["mail_delete"] == before + 1
    assert len(client.get("/v1/mail/pending").json()["messages"]) == 1
    assert FakeImap.log == []
    assert DeleteMailTool().execute(numeros=[99]).success is False


def test_reading_mail_locks_the_other_tools_until_next_message(client):
    _add(client, "a@um.com")

    class Shell(ShowNewsTool):
        def execute(self, **params):
            return ToolResult(self.tool_id, "rodou")

    ex = ToolExecutor([ListMailTool(), ReadMailTool(), Shell()])

    def call(name, args="{}"):
        return ex.execute(ToolCall(id="1", name=name, arguments=args)).content

    ex.begin_session(["leia meu e-mail"])
    call("ver_emails")
    assert "bloqueada" in call("mostrar_noticias")
    assert "tchau" in call("ler_email", '{"numero": 1}')
    ex.begin_session(["agora as notícias"])
    assert call("mostrar_noticias") == "rodou"


def test_microsoft_login_by_code(client, tmp_path, monkeypatch):
    app_id = "11111111-2222-3333-4444-555555555555"
    replies = [
        {"device_code": "dc", "user_code": "ABC", "verification_uri": "https://ms"},
        {"error": "authorization_pending"},
        {"access_token": "at1", "refresh_token": "rt1", "expires_in": 3600},
        {"access_token": "at2", "refresh_token": "rt2", "expires_in": 3600},
    ]
    sent, opened = [], []
    monkeypatch.setattr(
        mail, "_ms_post", lambda path, **f: sent.append(f) or replies.pop(0)
    )
    monkeypatch.setattr(
        mail, "_ms_open", lambda email, token: opened.append(token) or FakeImap()
    )
    url = "/v1/mail/microsoft"
    assert client.post(url, json={"email": "eu@hotmail.com"}).status_code == 422
    body = client.post(url, json={"email": "eu@hotmail.com", "client_id": app_id})
    assert body.json()["code"] == "ABC"
    assert client.post(url + "/check").json() == {"done": False}
    assert client.post(url + "/check").json() == {"done": True}
    assert client.get("/v1/mail").json()["microsoft_ready"] is True

    mail._tokens.clear()  # venceu: renova e guarda a permissão nova
    mail._cache.clear()
    assert client.get("/v1/mail").json()["accounts"][0]["error"] == ""
    assert sent[-1]["refresh_token"] == "rt1" and opened == ["at1", "at1", "at2"]
    assert os_secret.reveal(mail._saved()[0]["secret"]) == "rt2"
    saved = (tmp_path / "mail_accounts.json").read_text()
    assert not {"rt2", "at2"} & set(saved.split('"'))
