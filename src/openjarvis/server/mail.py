"""Caixa de entrada da dashboard: várias contas IMAP, só leitura.

Nada aqui marca, move, apaga ou envia mensagens, e o conteúdo não vai para o
assistente: um e-mail de estranhos poderia trazer ordens para ele.
"""

from __future__ import annotations

import html
import imaplib
import logging
import re
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from email import message_from_bytes, policy
from email.utils import parseaddr, parsedate_to_datetime
from html.parser import HTMLParser

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, SecretStr

from openjarvis.connectors.gmail_imap import (
    GmailIMAPConnector,
    _normalize_imap_port,
    _normalize_imap_security,
)
from openjarvis.connectors.imap import IMAPConnector, resolve_imap_host
from openjarvis.connectors.oauth import load_tokens, save_tokens
from openjarvis.core.paths import get_config_dir
from openjarvis.security.os_secret import protect, reveal

logger = logging.getLogger(__name__)

_PER_ACCOUNT, _TTL = 30, 50
_MAX_MESSAGE, _MAX_TEXT = 3_000_000, 100_000
_MICROSOFT = ("outlook.", "hotmail.", "live.", "msn.")
_ERRORS = (imaplib.IMAP4.error, OSError, ValueError)

_lock = threading.Lock()
_cache: dict[str, tuple[float, dict]] = {}


def _local_only(request: Request) -> None:
    """Um site que aponte o próprio domínio para 127.0.0.1 não lê os e-mails."""
    host = (request.url.hostname or "").lower()
    if host in {"127.0.0.1", "localhost", "::1"}:
        return
    if request.headers.get("authorization"):  # já conferida pelo AuthMiddleware
        return
    raise HTTPException(403, "E-mails só abrem neste computador")


mail_router = APIRouter(
    prefix="/v1/mail", tags=["mail"], dependencies=[Depends(_local_only)]
)


# ---- Contas ----


def _file() -> str:
    return str(get_config_dir() / "mail_accounts.json")


def _saved() -> list[dict]:
    return (load_tokens(_file()) or {}).get("accounts", [])


def _accounts() -> list[dict]:
    """As desta tela mais as já conectadas em DADOS (Gmail e IMAP)."""
    accounts = _saved()
    known = {a["email"].lower() for a in accounts}
    for connector in (GmailIMAPConnector(), IMAPConnector()):
        email, password, host, port, security, ok = connector._resolve_connection()
        if ok and email and password and email.lower() not in known:
            known.add(email.lower())
            accounts.append(
                {
                    "id": connector.connector_id,
                    "email": email,
                    "host": host,
                    "port": port,
                    "security": security,
                    "password": password,
                }
            )
    return accounts


def _find(account_id: str) -> dict:
    for account in _accounts():
        if account["id"] == account_id:
            return account
    raise HTTPException(404, "Essa conta não está mais conectada")


def _open(account: dict) -> imaplib.IMAP4:
    """INBOX aberta como somente leitura."""
    password = account.get("password") or reveal(account["secret"])
    return IMAPConnector()._open_authenticated_imap(
        account["email"],
        password,
        account["host"],
        account["port"],
        account["security"],
    )


def _explain(exc: Exception, email: str) -> str:
    """Mensagem para a pessoa; o texto do servidor fica só no log."""
    logger.warning("IMAP: %s", type(exc).__name__)
    if isinstance(exc, imaplib.IMAP4.error) and not isinstance(
        exc, imaplib.IMAP4.abort
    ):
        domain = email.rsplit("@", 1)[-1].lower()
        if domain.startswith(_MICROSOFT):
            return (
                "A Microsoft não aceita mais senha por IMAP em Outlook e Hotmail. "
                "Encaminhe essa caixa para outra conta conectada."
            )
        return (
            "E-mail ou senha recusados. Gmail, Yahoo e iCloud pedem uma "
            "senha de app, criada na segurança da conta."
        )
    if isinstance(exc, ValueError):
        return str(exc)
    return "O servidor de e-mail não respondeu. Confira o endereço e a porta."


# ---- Leitura ----


def _header(msg, name: str) -> str:
    try:
        return " ".join(str(msg.get(name, "")).split())
    except Exception:  # noqa: BLE001 — cabeçalho malformado não derruba a lista
        return ""


def _parse_row(meta: bytes, raw: bytes, account_id: str) -> dict | None:
    uid = re.search(rb"UID (\d+)", meta)
    if not uid:
        return None
    msg = message_from_bytes(raw, policy=policy.default)
    received = imaplib.Internaldate2tuple(meta)
    when = time.mktime(received) if received else 0
    if not when:
        try:
            when = parsedate_to_datetime(_header(msg, "Date")).timestamp()
        except (TypeError, ValueError):
            when = 0
    name, address = parseaddr(_header(msg, "From"))
    flags = re.search(rb"FLAGS \(([^)]*)\)", meta)
    return {
        "account": account_id,
        "uid": int(uid[1]),
        "from": name or address or "(sem remetente)",
        "address": address,
        "subject": _header(msg, "Subject") or "(sem assunto)",
        "date": when,
        "unread": b"\\Seen" not in (flags[1] if flags else b""),
    }


def _read_inbox(account: dict) -> dict:
    """As últimas mensagens e quantas há por ler, sem marcar nada."""
    imap = _open(account)
    try:
        exists = imap.untagged_responses.get("EXISTS") or [b"0"]
        total = int(exists[-1])
        rows: list[dict] = []
        if total:
            _, data = imap.fetch(
                f"{max(1, total - _PER_ACCOUNT + 1)}:{total}",
                "(UID FLAGS INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])",
            )
            for i, item in enumerate(data):
                if not isinstance(item, tuple):
                    continue
                # alguns servidores mandam as marcas depois do cabeçalho
                tail = data[i + 1] if i + 1 < len(data) else b""
                meta = item[0] + (tail if isinstance(tail, bytes) else b"")
                if row := _parse_row(meta, item[1], account["id"]):
                    rows.append(row)
        _, found = imap.uid("SEARCH", None, "UNSEEN")
        return {"rows": rows, "unread": len((found[0] or b"").split())}
    finally:
        IMAPConnector._close_imap(imap)


def _inbox(account: dict) -> dict:
    held = _cache.get(account["id"])
    if held and time.monotonic() - held[0] < _TTL:
        return held[1]
    try:
        result = {**_read_inbox(account), "error": ""}
    except _ERRORS as exc:
        last = held[1] if held else {"rows": [], "unread": 0}
        result = {**last, "error": _explain(exc, account["email"])}
    _cache[account["id"]] = (time.monotonic(), result)
    return result


class _Text(HTMLParser):
    """Só o texto do HTML: nada de imagens, scripts ou rastreadores."""

    _SKIP = {"script", "style", "head", "title"}
    _BREAK = {"br", "p", "div", "tr", "li", "h1", "h2", "h3", "table"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skipping = 0

    def handle_starttag(self, tag, attrs):
        if tag in self._SKIP:
            self.skipping += 1
        elif tag in self._BREAK:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self._SKIP:
            self.skipping = max(0, self.skipping - 1)

    def handle_data(self, data):
        if not self.skipping:
            self.parts.append(" ".join(data.split()) + " " if data.strip() else " ")


def html_to_text(source: str) -> str:
    parser = _Text()
    parser.feed(source)
    lines = [" ".join(line.split()) for line in "".join(parser.parts).splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _body(msg) -> str:
    part = msg.get_body(preferencelist=("plain", "html"))
    if part is None:
        return ""
    try:
        text = part.get_content()
    except (LookupError, ValueError):  # codificação inventada
        text = (part.get_payload(decode=True) or b"").decode("utf-8", "replace")
    if part.get_content_type() == "text/html":
        return html_to_text(text)
    return html.unescape(text).strip()


# ---- Rotas ----


class AccountRequest(BaseModel):
    email: str = Field(max_length=254)
    password: SecretStr
    host: str = Field("", max_length=253)
    port: int | None = None
    security: str = "tls"


@mail_router.get("")
def list_mail():
    accounts = _accounts()
    if not accounts:
        return {"accounts": [], "messages": []}
    with ThreadPoolExecutor(len(accounts)) as pool:
        boxes = list(pool.map(_inbox, accounts))
    messages = [row for box in boxes for row in box["rows"]]
    messages.sort(key=lambda m: -m["date"])
    return {
        "accounts": [
            {
                "id": a["id"],
                "email": a["email"],
                "unread": box["unread"],
                "error": box["error"],
                "removable": "secret" in a,
            }
            for a, box in zip(accounts, boxes)
        ],
        "messages": messages,
    }


@mail_router.post("/accounts")
def add_account(req: AccountRequest):
    """Entra de verdade na conta antes de guardar; a senha fica cifrada."""
    email = req.email.strip()
    password = req.password.get_secret_value().strip()
    if "@" not in email or not password:
        raise HTTPException(422, "Preencha o e-mail e a senha")
    if any(a["email"].lower() == email.lower() for a in _accounts()):
        raise HTTPException(409, "Essa conta já está conectada")
    if resolve_imap_host(email) == "imap.gmail.com":
        password = password.replace(" ", "")  # o Google mostra em blocos de 4
    try:
        security = _normalize_imap_security(req.security)
        account = {
            "id": uuid.uuid4().hex[:12],
            "email": email,
            "host": req.host.strip() or resolve_imap_host(email),
            "port": _normalize_imap_port(req.port, security),
            "security": security,
        }
        IMAPConnector._close_imap(_open({**account, "password": password}))
    except _ERRORS as exc:
        raise HTTPException(400, _explain(exc, email)) from exc
    account["secret"] = protect(password)
    with _lock:
        save_tokens(_file(), {"accounts": [*_saved(), account]})
    return {"id": account["id"], "email": email}


@mail_router.delete("/accounts/{account_id}")
def remove_account(account_id: str):
    """Esquece a conta e a senha neste PC; a caixa no provedor não muda."""
    with _lock:
        accounts = _saved()
        kept = [a for a in accounts if a["id"] != account_id]
        if len(kept) == len(accounts):
            raise HTTPException(404, "Essa conta é gerenciada na aba DADOS")
        save_tokens(_file(), {"accounts": kept})
    _cache.pop(account_id, None)
    return {"status": "ok"}


@mail_router.get("/{account_id}/{uid}")
def read_message(account_id: str, uid: int):
    account = _find(account_id)
    try:
        imap = _open(account)
        try:
            _, data = imap.uid("FETCH", str(uid), f"(BODY.PEEK[]<0.{_MAX_MESSAGE}>)")
        finally:
            IMAPConnector._close_imap(imap)
    except _ERRORS as exc:
        raise HTTPException(502, _explain(exc, account["email"])) from exc
    raw = next((d[1] for d in data or [] if isinstance(d, tuple)), None)
    if raw is None:
        raise HTTPException(404, "Essa mensagem não está mais na caixa de entrada")
    msg = message_from_bytes(raw, policy=policy.default)
    text = _body(msg)
    return {
        "subject": _header(msg, "Subject") or "(sem assunto)",
        "from": _header(msg, "From"),
        "to": _header(msg, "To"),
        "text": text[:_MAX_TEXT] or "(mensagem sem texto)",
        "attachments": [
            p.get_filename() or "anexo sem nome" for p in msg.iter_attachments()
        ],
        "cut": len(text) > _MAX_TEXT or len(raw) >= _MAX_MESSAGE,
    }
