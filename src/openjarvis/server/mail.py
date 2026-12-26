"""Caixa de entrada da dashboard: várias contas IMAP.

Ler não marca nada como lido. Apagar move para a lixeira da conta e só acontece
com um clique na tela: o assistente, que lê textos de estranhos, apenas pede.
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

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, SecretStr

from openjarvis.connectors.gmail_imap import (
    _UIDVALIDITY_ATTRIBUTE,
    GmailIMAPConnector,
    _normalize_imap_port,
    _normalize_imap_security,
    _read_uidvalidity,
)
from openjarvis.connectors.imap import IMAPConnector, resolve_imap_host
from openjarvis.connectors.oauth import load_tokens, save_tokens
from openjarvis.core.paths import get_config_dir
from openjarvis.security.os_secret import protect, reveal
from openjarvis.server import avatar_state
from openjarvis.server.world import _client

logger = logging.getLogger(__name__)

_PER_ACCOUNT, _TTL = 30, 50
_MAX_MESSAGE, _MAX_TEXT = 3_000_000, 100_000
_MICROSOFT = ("outlook.", "hotmail.", "live.", "msn.")
_ERRORS = (imaplib.IMAP4.error, OSError, ValueError)
_MS_HOST = "outlook.office365.com"
_MS_LOGIN = "https://login.microsoftonline.com/common/oauth2/v2.0/"
_MS_SCOPE = "https://outlook.office.com/IMAP.AccessAsUser.All offline_access"

_lock = threading.Lock()
_cache: dict[str, tuple[float, dict]] = {}
_tokens: dict[str, tuple[float, str]] = {}  # conta Microsoft: validade e acesso
_ms_flow: dict = {}  # login da Microsoft em andamento
_pending: list[dict] = []  # o que o assistente pediu para apagar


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


def _save(**changes) -> None:
    """Grava só o que mudou; chame com ``_lock``."""
    save_tokens(_file(), {**(load_tokens(_file()) or {}), **changes})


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


def _ms_post(path: str, **form) -> dict:
    with _client() as client:
        try:
            return client.post(_MS_LOGIN + path, data=form).json()
        except httpx.HTTPError as exc:
            raise OSError("A Microsoft não respondeu") from exc


def _ms_error(reply: dict) -> str:
    text = reply.get("error_description", "")
    if any(c in text for c in ("AADSTS700016", "AADSTS50059", "AADSTS900")):
        return "A Microsoft não reconheceu o ID do aplicativo. Confira se copiou certo."
    if "AADSTS7000218" in text or "AADSTS70002" in text:
        return (
            "Falta ligar 'Permitir fluxos de cliente público' em Autenticação, "
            "no registro do aplicativo."
        )
    if reply.get("error") == "authorization_declined":
        return "O acesso foi recusado na página da Microsoft."
    if reply.get("error") in {"expired_token", "invalid_grant"}:
        return "O login da Microsoft venceu. Entre de novo."
    return f"A Microsoft recusou o login ({reply.get('error', 'sem motivo')})."


def _ms_token(account: dict) -> str:
    """Acesso de cerca de 1 h, renovado com a permissão guardada."""
    with _lock:
        until, token = _tokens.get(account["id"], (0, ""))
        if time.monotonic() < until:
            return token
        saved = _saved()
        # a permissão muda a cada renovação: vale a do arquivo, não a da memória
        stored = next((a for a in saved if a["id"] == account["id"]), None)
        if stored is None:
            raise ValueError("Essa conta não está mais conectada")
        reply = _ms_post(
            "token",
            grant_type="refresh_token",
            client_id=stored["client_id"],
            refresh_token=reveal(stored["secret"]),
            scope=_MS_SCOPE,
        )
        if "access_token" not in reply:
            raise ValueError(_ms_error(reply))
        if reply.get("refresh_token"):
            stored["secret"] = protect(reply["refresh_token"])
            _save(accounts=saved)
        _hold_token(account["id"], reply)
        return reply["access_token"]


def _hold_token(account_id: str, reply: dict) -> None:
    life = int(reply.get("expires_in", 3600)) - 120
    _tokens[account_id] = (time.monotonic() + life, reply["access_token"])


def _ms_open(email: str, token: str) -> imaplib.IMAP4:
    connector = IMAPConnector()
    imap = connector._make_imap_client(_MS_HOST, 993, "tls")
    # a segunda resposta, vazia, só é pedida quando o servidor recusa
    answers = iter([f"user={email}\x01auth=Bearer {token}\x01\x01".encode()])
    try:
        imap.authenticate("XOAUTH2", lambda _: next(answers, b""))
        status, _ = imap.select("INBOX", readonly=True)
        if status != "OK":
            raise imaplib.IMAP4.error("INBOX")
        setattr(imap, _UIDVALIDITY_ATTRIBUTE, _read_uidvalidity(imap))
        return imap
    except Exception:
        connector._close_imap(imap)
        raise


def _open(account: dict) -> imaplib.IMAP4:
    """INBOX aberta como somente leitura."""
    if "client_id" in account:
        return _ms_open(account["email"], _ms_token(account))
    password = account.get("password") or reveal(account["secret"])
    return IMAPConnector()._open_authenticated_imap(
        account["email"],
        password,
        account["host"],
        account["port"],
        account["security"],
    )


def _explain(exc: Exception, email: str, microsoft: bool = False) -> str:
    """Mensagem para a pessoa; o texto do servidor fica só no log."""
    logger.warning("IMAP: %s", type(exc).__name__)
    if isinstance(exc, imaplib.IMAP4.error) and not isinstance(
        exc, imaplib.IMAP4.abort
    ):
        if microsoft:
            return (
                "A Microsoft não abriu a caixa. Confira se o e-mail é o mesmo do "
                "login e se o IMAP está ligado em Outlook.com, Configurações, "
                "Encaminhamento e IMAP."
            )
        domain = email.rsplit("@", 1)[-1].lower()
        if domain.startswith(_MICROSOFT):
            return (
                "A Microsoft não aceita mais senha por IMAP em Outlook e Hotmail. "
                "Marque 'Conta Microsoft' para entrar pelo login oficial."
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
    flags = re.search(rb"FLAGS \(([^)]*)\)", meta)
    marks = flags[1] if flags else b""
    if not uid or b"\\Deleted" in marks:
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
    return {
        "account": account_id,
        "uid": int(uid[1]),
        "from": name or address or "(sem remetente)",
        "address": address,
        "subject": _header(msg, "Subject") or "(sem assunto)",
        "date": when,
        "unread": b"\\Seen" not in marks,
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
                    # sem isto, um número reaproveitado apagaria outra mensagem
                    row["box"] = getattr(imap, _UIDVALIDITY_ATTRIBUTE)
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
        why = _explain(exc, account["email"], "client_id" in account)
        result = {**last, "error": why}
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


class MicrosoftRequest(BaseModel):
    email: str = Field(max_length=254)
    client_id: str = Field("", max_length=64)


class MessageRef(BaseModel):
    account: str
    uid: int = Field(gt=0)
    box: str


class DeleteRequest(BaseModel):
    messages: list[MessageRef] = Field(min_length=1, max_length=100)


def read_inboxes() -> dict:
    """Todas as contas juntas, das mensagens mais novas às mais antigas."""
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


@mail_router.get("")
def list_mail():
    ready = bool((load_tokens(_file()) or {}).get("microsoft_client_id"))
    return {**read_inboxes(), "microsoft_ready": ready}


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
        _save(accounts=[*_saved(), account])
    return {"id": account["id"], "email": email}


@mail_router.post("/microsoft")
def start_microsoft(req: MicrosoftRequest):
    """Login por código: a senha é digitada na Microsoft, em qualquer aparelho."""
    email = req.email.strip()
    saved_id = (load_tokens(_file()) or {}).get("microsoft_client_id", "")
    client_id = req.client_id.strip().lower() or saved_id
    if "@" not in email:
        raise HTTPException(422, "Preencha o e-mail")
    if not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", client_id):
        raise HTTPException(422, "Cole o ID do aplicativo (cliente) da Microsoft")
    if any(a["email"].lower() == email.lower() for a in _accounts()):
        raise HTTPException(409, "Essa conta já está conectada")
    try:
        reply = _ms_post("devicecode", client_id=client_id, scope=_MS_SCOPE)
    except OSError as exc:
        raise HTTPException(502, str(exc)) from exc
    if "device_code" not in reply:
        raise HTTPException(400, _ms_error(reply))
    with _lock:
        _save(microsoft_client_id=client_id)
        _ms_flow.clear()
        _ms_flow.update(email=email, client_id=client_id, code=reply["device_code"])
    return {
        "code": reply["user_code"],
        "url": reply["verification_uri"],
        "interval": int(reply.get("interval", 5)),
    }


@mail_router.post("/microsoft/check")
def check_microsoft():
    """A tela pergunta de tempos em tempos se a pessoa já entrou."""
    flow = dict(_ms_flow)
    if not flow:
        raise HTTPException(409, "Comece o login de novo")
    try:
        reply = _ms_post(
            "token",
            grant_type="urn:ietf:params:oauth:grant-type:device_code",
            client_id=flow["client_id"],
            device_code=flow["code"],
        )
        if reply.get("error") in {"authorization_pending", "slow_down"}:
            return {"done": False}
        _ms_flow.clear()
        if not reply.get("access_token") or not reply.get("refresh_token"):
            raise ValueError(_ms_error(reply))
        IMAPConnector._close_imap(_ms_open(flow["email"], reply["access_token"]))
    except _ERRORS as exc:
        raise HTTPException(400, _explain(exc, flow["email"], True)) from exc
    account = {
        "id": uuid.uuid4().hex[:12],
        "email": flow["email"],
        "client_id": flow["client_id"],
        "secret": protect(reply["refresh_token"]),
    }
    with _lock:
        _hold_token(account["id"], reply)
        _save(accounts=[*_saved(), account])
    return {"done": True}


@mail_router.delete("/accounts/{account_id}")
def remove_account(account_id: str):
    """Esquece a conta e a senha neste PC; a caixa no provedor não muda."""
    with _lock:
        accounts = _saved()
        kept = [a for a in accounts if a["id"] != account_id]
        if len(kept) == len(accounts):
            raise HTTPException(404, "Essa conta é gerenciada na aba DADOS")
        _save(accounts=kept)
    _cache.pop(account_id, None)
    _tokens.pop(account_id, None)
    return {"status": "ok"}


# ---- Apagar ----


def _trash(imap: imaplib.IMAP4) -> str:
    """Nome da lixeira, do jeito que o servidor escreve."""
    _, folders = imap.list()
    by_name = ""
    for line in folders or []:
        found = isinstance(line, bytes) and re.match(
            rb'\(([^)]*)\) (?:"[^"]*"|NIL) (.+)$', line
        )
        if not found:
            continue
        name = found[2].decode("ascii", "replace")
        if rb"\trash" in found[1].lower():
            return name
        last = re.split(r"[./]", name.strip('"'))[-1].lower()
        if last in {"trash", "lixeira", "deleted", "deleted items", "deleted messages"}:
            by_name = by_name or name
    if not by_name:
        raise ValueError("Não achei a lixeira dessa conta, então não apaguei nada")
    return by_name


def _to_trash(account: dict, refs: list[MessageRef]) -> None:
    imap = _open(account)
    try:
        if {r.box for r in refs} != {getattr(imap, _UIDVALIDITY_ATTRIBUTE)}:
            raise ValueError("A caixa mudou. Atualize a lista e tente de novo")
        trash = _trash(imap)
        _, caps = imap.capability()
        can = (caps[0] or b"").upper().split()
        if imap.select("INBOX")[0] != "OK":
            raise ValueError("O servidor não deixou apagar nessa caixa")
        uids = ",".join(str(r.uid) for r in refs)
        if b"MOVE" in can:
            done = imap.uid("MOVE", uids, trash)[0] == "OK"
        else:
            done = (
                imap.uid("COPY", uids, trash)[0] == "OK"
                and imap.uid("STORE", uids, "+FLAGS.SILENT", r"(\Deleted)")[0] == "OK"
            )
            # EXPUNGE comum levaria junto o que outro programa marcou
            if done and b"UIDPLUS" in can:
                imap.uid("EXPUNGE", uids)
        if not done:
            raise ValueError("O servidor recusou mover para a lixeira")
    finally:
        IMAPConnector._close_imap(imap)


def ask_delete(rows: list[dict]) -> None:
    """Pedido do assistente: abre a confirmação na tela e não apaga nada."""
    _pending[:] = rows
    avatar_state.ask_mail_delete()


@mail_router.get("/pending")
def pending_delete():
    return {"messages": _pending}


@mail_router.post("/delete")
def delete_messages(req: DeleteRequest):
    """Move para a lixeira; chamado só pelo botão de confirmação."""
    by_account: dict[str, list[MessageRef]] = {}
    for ref in req.messages:
        by_account.setdefault(ref.account, []).append(ref)
    failed = []
    for account_id, refs in by_account.items():
        account = _find(account_id)
        try:
            _to_trash(account, refs)
        except _ERRORS as exc:
            why = _explain(exc, account["email"], "client_id" in account)
            failed.append(f"{account['email']}: {why}")
        _cache.pop(account_id, None)
    _pending.clear()
    if failed:
        raise HTTPException(502, " ".join(failed))
    return {"status": "ok"}


@mail_router.get("/{account_id}/{uid}")
def read_message(account_id: str, uid: int) -> dict:
    account = _find(account_id)
    try:
        imap = _open(account)
        try:
            _, data = imap.uid("FETCH", str(uid), f"(BODY.PEEK[]<0.{_MAX_MESSAGE}>)")
        finally:
            IMAPConnector._close_imap(imap)
    except _ERRORS as exc:
        why = _explain(exc, account["email"], "client_id" in account)
        raise HTTPException(502, why) from exc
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
