"""Notícias no globo e cotações, sem rede."""

from __future__ import annotations

import time

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from openjarvis.server import avatar_state, world
from openjarvis.server.world_places import PLACES, locate
from openjarvis.tools.world_tools import QuotesTool, ShowNewsTool


@pytest.fixture(autouse=True)
def clean(monkeypatch, tmp_path):
    world._cache.clear()
    monkeypatch.setattr(world, "get_config_dir", lambda: tmp_path)


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(world.world_router)
    return TestClient(app)


def _rss(*rows, age=60):
    when = time.strftime("%a, %d %b %Y %H:%M:%S GMT", time.gmtime(time.time() - age))
    items = "".join(
        f"<item><title>{title} - G1</title><link>{url}</link>"
        f"<pubDate>{when}</pubDate><description>{'&lt;li&gt;' * outlets}"
        '</description><source url="https://g1.globo.com">G1</source></item>'
        for title, url, outlets in rows
    )
    return f"<rss><channel>{items}</channel></rss>".encode()


def _news_web(monkeypatch, world_feed, topic_feed):
    def handler(request: httpx.Request):
        if "trends" in request.url.host:
            return httpx.Response(200, content=b"<rss/>")
        feed = topic_feed if "search" in request.url.path else world_feed
        return httpx.Response(200, content=feed)

    monkeypatch.setattr(
        world, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )


@pytest.mark.parametrize(
    ("title", "place"),
    [
        ("Rússia e Ucrânia trocam acusações", "Rússia"),
        ("Coreia do Sul diz que houve ataque", "Coreia do Sul"),
        ("Avalanche de lama no Peru mata 73", "Peru"),
        ("Receita de peru de Natal", None),
        ("Trump assina memorando", "Washington"),
        ("Elefantes fazem festa em escola na Tailândia; vídeo", "Tailândia"),
        ("Míssil era russo, diz governo", "Rússia"),
    ],
)
def test_locate(title, place):
    found = locate(title)
    assert (found[0] if found else None) == place


def test_places_are_on_earth():
    assert all(-90 <= lat <= 90 and -180 <= lon <= 180 for _, lat, lon, _ in PLACES)


def test_news_ranks_dedupes_and_drops_old_or_unsafe(monkeypatch, client):
    same = "Bitcoin dispara depois de decisão dos EUA sobre juros"
    _news_web(
        monkeypatch,
        _rss(
            ("Japão amplia gastos militares", "https://x/1", 5),
            (same, "https://x/2", 5),
            ("França reforça segurança", "javascript:alert(1)", 5),
        ),
        _rss((same + " hoje", "https://x/3", 0)),
    )
    items = client.get("/v1/world/news").json()["items"]
    assert [i["place"] for i in items] == ["Japão", "Washington"]
    assert items[1]["topic"]  # também veio de um assunto marcado

    world._cache.clear()
    old = _rss(("Japão ontem", "https://x/1", 5), age=3 * 86400)
    _news_web(monkeypatch, old, old)
    assert client.get("/v1/world/news").json()["items"] == []


def test_topics_are_saved_and_open_only_accepts_listed_news(monkeypatch, client):
    opened = []
    monkeypatch.setattr(world.webbrowser, "open", opened.append)
    client.put("/v1/world/topics", json={"topics": [" Clima ", "Clima", ""]})
    feed = _rss(("Terremoto no Chile", "https://x/9", 1))
    _news_web(monkeypatch, feed, feed)
    news = client.get("/v1/world/news").json()
    assert news["topics"] == ["Clima"]
    assert client.post("/v1/world/open", json={"id": "zzz"}).status_code == 404
    client.post("/v1/world/open", json={"id": news["items"][0]["id"]})
    assert opened == ["https://x/9"]


def test_quotes_survive_one_source_down(monkeypatch, client):
    def handler(request: httpx.Request):
        if "binance" in request.url.host:
            coin = {
                "symbol": "BTCUSDT",
                "lastPrice": "50000",
                "priceChangePercent": "1.5",
                "closeTime": 1000,
            }
            return httpx.Response(200, json=[coin])
        if "DerivativeQuotation" in request.url.path:
            contracts = [
                {
                    "symb": symb,
                    "mkt": {"cd": "FUT"},
                    "asset": {"AsstSummry": {"tradQty": qty}},
                    "SctyQtn": {"curPrc": price, "prvsDayAdjstmntPric": 5600},
                }
                for symb, qty, price in (("WDOG27", 5, 5700), ("WDOF27", 900, 5656))
            ]
            return httpx.Response(200, json={"Scty": contracts})
        if request.url.path.endswith("WDOF27"):
            minutes = [
                {"dtTm": f"09:{i:02}:00", "closPric": 5600 + i} for i in range(20)
            ]
            floor = {"date": "2026-12-23", "scty": {"lstQtn": minutes}}
            return httpx.Response(200, json={"TradgFlr": floor})
        return httpx.Response(500)

    monkeypatch.setattr(
        world, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )
    quotes = {q["id"]: q for q in client.get("/v1/world/markets").json()["quotes"]}
    assert set(quotes) == {"BTC", "WDO"}
    assert (quotes["WDO"]["price"], quotes["WDO"]["change"]) == (5.656, 1.0)
    candles = client.get("/v1/world/chart/WDO").json()["candles"]
    assert [(c["o"], c["c"]) for c in candles] == [(5.6, 5.614), (5.615, 5.619)]
    assert client.get("/v1/world/chart/IBOV").status_code == 502
    assert client.get("/v1/world/chart/xx").status_code == 404
    spoken = QuotesTool().execute().content
    assert "DÓLAR FUT: R$ 5,6560 (+1,00%)" in spoken
    assert "BITCOIN: US$ 50.000,00 (+1,50%)" in spoken


def test_tool_asks_the_dashboard_to_show_and_close(monkeypatch):
    item = {"title": "Eleição no Chile", "source": "G1", "place": "Chile"}
    monkeypatch.setattr(world, "fetch_news", lambda topic: [item])
    before = avatar_state.get_state()["news"]["seq"]
    assert "Eleição no Chile" in ShowNewsTool().execute(assunto="Chile").content
    news = avatar_state.get_state()["news"]
    assert news == {"seq": before + 1, "count": 20, "topic": "Chile"}
    ShowNewsTool().execute(quantidade=0)
    assert avatar_state.get_state()["news"]["count"] == 0
