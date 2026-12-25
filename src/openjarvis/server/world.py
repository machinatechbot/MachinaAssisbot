"""Notícias do mundo e cotações da dashboard, de fontes públicas sem chave.

Notícias: Google Notícias (RSS). Cripto: Binance. Bolsas e moedas: Yahoo.
Dólar futuro: B3 (minicontrato mais negociado, com o atraso do site deles).
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
import webbrowser
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import quote, urlsplit
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from openjarvis.core.paths import get_config_dir
from openjarvis.server.world_places import locate

logger = logging.getLogger(__name__)
world_router = APIRouter(prefix="/v1/world", tags=["world"])

DEFAULT_TOPICS = ["Economia", "Bitcoin", "Inteligência artificial", "Guerra"]
_NEWS_TTL, _QUOTE_TTL, _CHART_TTL = 600, 30, 120
_NEWS = "https://news.google.com/rss/"
_LANG = "hl=pt-BR&gl=BR&ceid=BR:pt-419"
_YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/"
_BINANCE = "https://api.binance.com/api/v3/"
_B3 = "https://cotacao.b3.com.br/mds/api/v1/"

# id, nome, fonte, código, moeda ("" = pontos)
MARKETS = [
    ("IBOV", "IBOVESPA", "yahoo", "^BVSP", ""),
    ("SPX", "S&P 500", "yahoo", "^GSPC", ""),
    ("NDX", "NASDAQ", "yahoo", "^IXIC", ""),
    ("WDO", "DÓLAR FUT", "b3", "WDO", "R$"),
    ("USD", "DÓLAR", "yahoo", "BRL=X", "R$"),
    ("EUR", "EURO", "yahoo", "EURBRL=X", "R$"),
    ("GBP", "LIBRA", "yahoo", "GBPBRL=X", "R$"),
    ("BTC", "BITCOIN", "binance", "BTCUSDT", "US$"),
    ("ETH", "ETHEREUM", "binance", "ETHUSDT", "US$"),
    ("SOL", "SOLANA", "binance", "SOLUSDT", "US$"),
    ("BNB", "BNB", "binance", "BNBUSDT", "US$"),
    ("XRP", "XRP", "binance", "XRPUSDT", "US$"),
]

_cache: dict[str, tuple[float, Any]] = {}
_locks: dict[str, threading.Lock] = {}


def _cached(key: str, ttl: float, load) -> Any:
    """Uma busca por vez; se a fonte cair, continua valendo a última leitura."""
    with _locks.setdefault(key, threading.Lock()):
        held = _cache.get(key)
        if held and time.monotonic() - held[0] < ttl:
            return held[1]
        try:
            value = load()
        except (httpx.HTTPError, ET.ParseError, LookupError, ValueError, TypeError):
            logger.warning("Fonte %s falhou", key, exc_info=True)
            if held is None:
                raise
            value = held[1]
        _cache[key] = (time.monotonic(), value)
        return value


def _client() -> httpx.Client:
    # só IPv4: com IPv6 sem rota, cada conexão espera uns 12 s antes de desistir
    return httpx.Client(
        transport=httpx.HTTPTransport(local_address="0.0.0.0"),
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
        timeout=12,
        follow_redirects=True,
    )


def _get(client: httpx.Client, url: str) -> httpx.Response:
    resp = client.get(url)
    resp.raise_for_status()
    return resp


def _together(jobs) -> list[Any]:
    """Faz os pedidos ao mesmo tempo; o que falhar volta como exceção."""

    def attempt(job):
        try:
            return job()
        except (httpx.HTTPError, LookupError, ValueError, TypeError) as exc:
            return exc

    with ThreadPoolExecutor(12) as pool:
        return list(pool.map(attempt, jobs))


# ---- Notícias ----


def _topics_file():
    return get_config_dir() / "news_topics.json"


def load_topics() -> list[str]:
    try:
        topics = json.loads(_topics_file().read_text(encoding="utf-8"))
        return [t for t in topics if isinstance(t, str)][:8]
    except (OSError, ValueError, TypeError):
        return DEFAULT_TOPICS


def _parse_feed(xml: bytes, topic: str) -> list[dict]:
    items = []
    for pos, node in enumerate(ET.fromstring(xml).iterfind(".//item")):
        source = (node.findtext("source") or "").strip()
        title = (node.findtext("title") or "").strip().removesuffix(f" - {source}")
        url = node.findtext("link") or ""
        try:
            when = parsedate_to_datetime(node.findtext("pubDate") or "").timestamp()
        except ValueError:
            continue
        if not title or urlsplit(url).scheme != "https":
            continue
        # o Google lista na descrição até 5 veículos que deram a mesma notícia
        outlets = max(1, (node.findtext("description") or "").count("<li>"))
        site = node.find("source")
        items.append(
            {
                "id": hashlib.sha1(title.encode()).hexdigest()[:12],
                "title": title,
                "source": source,
                "url": url,
                "published": when,
                "outlets": outlets,
                "topic": topic,
                "home": urlsplit(
                    site.get("url", "") if site is not None else ""
                ).netloc,
                # a primeira de cada assunto marcado disputa com os destaques do mundo
                "score": (14.5 - pos * 2) if topic else (10 - pos * 0.3) + outlets,
            }
        )
    return items


def _words(title: str) -> set[str]:
    return {w for w in re.findall(r"\w+", title.lower()) if len(w) > 3}


def rank_news(items: list[dict], now: float, limit: int = 20) -> list[dict]:
    """As mais relevantes, sem repetir assunto e só com lugar para o globo."""
    chosen: list[dict] = []
    for item in sorted(items, key=lambda i: -i["score"]):
        if now - item["published"] > 48 * 3600:
            continue
        words = _words(item["title"])
        twin = next(
            (
                c
                for c in chosen
                if len(words & _words(c["title"])) >= 0.5 * min(len(words), 8)
            ),
            None,
        )
        if twin:
            twin["topic"] = twin["topic"] or item["topic"]
            continue
        place = locate(item["title"])
        if place is None and item["home"].endswith(".br"):
            place = ("Brasil (veículo)", -15.8, -47.9)
        if place is None:
            continue
        item = {k: v for k, v in item.items() if k != "home"}
        item["place"], item["lat"], item["lon"] = place
        chosen.append(item)
        if len(chosen) == limit:
            break
    return chosen


def fetch_news(only: str = "") -> list[dict]:
    """As 20 mais relevantes; com ``only``, apenas sobre esse assunto."""
    topics = [only] if only else load_topics()

    def load() -> list[dict]:
        urls = [(t, f"{_NEWS}search?q={quote(t + ' when:1d')}&{_LANG}") for t in topics]
        if not only:
            urls.append(("", f"{_NEWS}headlines/section/topic/WORLD?{_LANG}"))
        with _client() as client:
            feeds = _together(lambda url=url: _get(client, url) for _, url in urls)
        items: list[dict] = []
        for (topic, _), feed in zip(urls, feeds):
            if isinstance(feed, httpx.Response):
                items += _parse_feed(feed.content, topic)
        if not items:
            raise ValueError("nenhuma fonte de notícias respondeu")
        return rank_news(items, time.time())

    return _cached("news:" + "|".join(topics), _NEWS_TTL, load)


def _trending() -> list[str]:
    def load() -> list[str]:
        with _client() as client:
            feed = _get(client, "https://trends.google.com/trending/rss?geo=BR")
        titles = ET.fromstring(feed.content).iterfind(".//item/title")
        return [t.text for t in titles if t.text][:10]

    try:
        return _cached("trends", _NEWS_TTL, load)
    except (httpx.HTTPError, ET.ParseError):
        return []


# ---- Mercado ----


def _yahoo_quote(client: httpx.Client, code: str) -> tuple:
    resp = _get(client, f"{_YAHOO}{quote(code)}?range=1d&interval=1d")
    meta = resp.json()["chart"]["result"][0]["meta"]
    price = meta["regularMarketPrice"]
    change = meta.get("regularMarketChangePercent")
    if change is None:
        change = (price / meta["chartPreviousClose"] - 1) * 100
    return price, change, meta["regularMarketTime"]


def _b3_contract(client: httpx.Client, code: str) -> dict:
    """O vencimento mais negociado, que é o que o mercado acompanha."""
    data = (_get(client, f"{_B3}DerivativeQuotation/{code}")).json()
    traded = [
        c
        for c in data["Scty"]
        if c["mkt"]["cd"] == "FUT" and c["SctyQtn"].get("curPrc")
    ]
    return max(traded, key=lambda c: c["asset"]["AsstSummry"].get("tradQty", 0))


def _b3_day(client: httpx.Client, symbol: str) -> list[tuple[float, float]]:
    """(hora, preço) de cada minuto do último pregão, em reais por dólar."""
    resp = _get(client, f"{_B3}DailyFluctuationHistory/{symbol}")
    floor = resp.json()["TradgFlr"]
    zone = ZoneInfo("America/Sao_Paulo")
    return [
        (
            datetime.fromisoformat(f"{floor['date']}T{q['dtTm']}")
            .replace(tzinfo=zone)
            .timestamp(),
            q["closPric"] / 1000,
        )
        for q in floor["scty"]["lstQtn"]
    ]


def _b3_quote(client: httpx.Client, code: str) -> tuple:
    contract = _b3_contract(client, code)
    quote_ = contract["SctyQtn"]
    day = _b3_day(client, contract["symb"])
    change = (quote_["curPrc"] / quote_["prvsDayAdjstmntPric"] - 1) * 100
    return quote_["curPrc"] / 1000, change, day[-1][0]


def fetch_quotes() -> list[dict]:
    def load() -> list[dict]:
        with _client() as client:
            coins = [m[3] for m in MARKETS if m[2] == "binance"]
            symbols = quote(json.dumps(coins, separators=(",", ":")))
            crypto, *others = _together(
                [
                    lambda: _get(client, f"{_BINANCE}ticker/24hr?symbols={symbols}"),
                    *(
                        lambda read=read, code=code: read(client, code)
                        for read, code in (
                            (_yahoo_quote if m[2] == "yahoo" else _b3_quote, m[3])
                            for m in MARKETS
                            if m[2] != "binance"
                        )
                    ),
                ]
            )
        found = {}
        if isinstance(crypto, httpx.Response):
            for c in crypto.json():
                found[c["symbol"]] = (
                    float(c["lastPrice"]),
                    float(c["priceChangePercent"]),
                    c["closeTime"] / 1000,
                )
        codes = [m[3] for m in MARKETS if m[2] != "binance"]
        for code, result in zip(codes, others):
            if isinstance(result, tuple):
                found[code] = result
            else:
                logger.warning("Cotação %s falhou: %s", code, result)
        if not found:
            raise ValueError("nenhuma fonte de cotações respondeu")
        return [
            {
                "id": id_,
                "name": name,
                "unit": unit,
                "price": found[code][0],
                "change": round(found[code][1], 2),
                "time": found[code][2],
            }
            for id_, name, _, code, unit in MARKETS
            if code in found
        ]

    return _cached("quotes", _QUOTE_TTL, load)


def _candles(id_: str) -> list[dict]:
    _, _, kind, code, _ = next(m for m in MARKETS if m[0] == id_)
    with _client() as client:
        if kind == "binance":
            url = f"{_BINANCE}klines?symbol={code}&interval=1h&limit=48"
            rows = [
                [k[0] / 1000, *map(float, k[1:5])] for k in (_get(client, url)).json()
            ]
        elif kind == "yahoo":
            url = f"{_YAHOO}{quote(code)}?range=5d&interval=1h"
            data = (_get(client, url)).json()["chart"]["result"][0]
            q = data["indicators"]["quote"][0]
            rows = [
                r
                for r in zip(
                    data["timestamp"], q["open"], q["high"], q["low"], q["close"]
                )
                if None not in r
            ][-48:]
        else:  # a B3 dá minuto a minuto; junta de 15 em 15
            contract = _b3_contract(client, code)
            day = _b3_day(client, contract["symb"])
            rows = []
            for i in range(0, len(day), 15):
                prices = [p for _, p in day[i : i + 15]]
                rows.append(
                    (day[i][0], prices[0], max(prices), min(prices), prices[-1])
                )
    return [dict(zip("tohlc", row)) for row in rows]


# ---- Rotas ----


class TopicsRequest(BaseModel):
    topics: list[str] = Field(max_length=8)


class OpenRequest(BaseModel):
    id: str


@world_router.get("/news")
def get_news(topic: str = ""):
    try:
        items = fetch_news(topic.strip()[:60])
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "As fontes de notícias não responderam") from exc
    return {"topics": load_topics(), "trending": _trending(), "items": items}


@world_router.put("/topics")
def put_topics(req: TopicsRequest):
    """Assuntos marcados: entram na conta das mais relevantes."""
    clean = [" ".join(t.split())[:60] for t in req.topics]
    topics = list(dict.fromkeys(t for t in clean if t))
    _topics_file().parent.mkdir(parents=True, exist_ok=True)
    _topics_file().write_text(json.dumps(topics, ensure_ascii=False), encoding="utf-8")
    return {"topics": topics}


@world_router.post("/open")
def open_news(req: OpenRequest):
    """Abre a matéria no navegador; só links que vieram das buscas daqui."""
    for key, (_, items) in _cache.items():
        if key.startswith("news:"):
            for item in items:
                if item["id"] == req.id:
                    webbrowser.open(item["url"])
                    return {"status": "ok"}
    raise HTTPException(404, "Essa notícia saiu da lista; atualize o painel")


@world_router.get("/markets")
def get_markets():
    try:
        return {"quotes": fetch_quotes()}
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "As fontes de cotações não responderam") from exc


@world_router.get("/chart/{id_}")
def get_chart(id_: str):
    if id_ not in {m[0] for m in MARKETS}:
        raise HTTPException(404, "Ativo desconhecido")
    try:
        candles = _cached(f"chart:{id_}", _CHART_TTL, lambda: _candles(id_))
    except (httpx.HTTPError, LookupError, ValueError, TypeError) as exc:
        raise HTTPException(502, "O gráfico não respondeu") from exc
    return {"id": id_, "candles": candles}
