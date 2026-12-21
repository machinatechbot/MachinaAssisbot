#!/usr/bin/env python3
"""
Test script para medir performance do modo live (streaming) do Machina.
Mede: time-to-first-token, throughput (tokens/s), latência total.
"""

import asyncio
import time
import json
import statistics
from dataclasses import dataclass
from typing import List
import httpx
import websockets


@dataclass
class StreamMetrics:
    first_token_ms: float
    total_tokens: int
    total_time_ms: float
    tokens_per_second: float
    latency_per_token_ms: List[float]


async def test_rest_streaming(
    base_url: str = "http://localhost:5701",
    model: str = "qwen3.5:4b",
    prompt: str = "Explique o que é inteligência artificial em 3 parágrafos.",
    runs: int = 5
) -> List[StreamMetrics]:
    """Testa streaming via REST API (SSE)."""
    print(f"\n{'='*60}")
    print(f"TESTE REST STREAMING - {runs} execuções")
    print(f"{'='*60}")

    metrics_list = []

    async with httpx.AsyncClient(timeout=120.0) as client:
        for i in range(runs):
            print(f"\nExecução {i+1}/{runs}...")

            start_total = time.perf_counter()
            first_token_time = None
            token_times = []
            token_count = 0

            try:
                async with client.stream(
                    "POST",
                    f"{base_url}/v1/chat/completions",
                    json={
                        "model": model,
                        "messages": [{"role": "user", "content": prompt}],
                        "stream": True,
                        "max_tokens": 500,
                        "temperature": 0.7
                    }
                ) as response:
                    if response.status_code != 200:
                        error_text = await response.aread()
                        print(f"  Erro HTTP {response.status_code}: {error_text}")
                        continue

                    async for line in response.aiter_lines():
                        now = time.perf_counter()

                        if first_token_time is None:
                            first_token_time = now
                            print(f"  Primeiro token: {(first_token_time - start_total)*1000:.1f}ms")

                        if line.startswith("data: "):
                            data_str = line[6:]
                            if data_str.strip() == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                                if "choices" in chunk and chunk["choices"]:
                                    delta = chunk["choices"][0].get("delta", {})
                                    if delta.get("content"):
                                        token_count += 1
                                        token_times.append(now)
                            except json.JSONDecodeError:
                                pass

            except Exception as e:
                print(f"  Erro: {e}")
                continue

            total_time = time.perf_counter() - start_total

            if first_token_time and token_count > 0:
                first_token_ms = (first_token_time - start_total) * 1000
                total_time_ms = total_time * 1000
                tps = token_count / total_time if total_time > 0 else 0

                # Latência entre tokens
                latencies = []
                if len(token_times) > 1:
                    for j in range(1, len(token_times)):
                        latencies.append((token_times[j] - token_times[j-1]) * 1000)

                metrics = StreamMetrics(
                    first_token_ms=first_token_ms,
                    total_tokens=token_count,
                    total_time_ms=total_time_ms,
                    tokens_per_second=tps,
                    latency_per_token_ms=latencies
                )
                metrics_list.append(metrics)

                print(f"  Tokens: {token_count}")
                print(f"  Tempo total: {total_time_ms:.1f}ms")
                print(f"  Throughput: {tps:.1f} tokens/s")
                if latencies:
                    print(f"  Latência média entre tokens: {statistics.mean(latencies):.1f}ms")
            else:
                print(f"  Falha: nenhum token recebido")

    return metrics_list


async def test_websocket_streaming(
    base_url: str = "ws://localhost:5701",
    model: str = "qwen3.5:4b",
    prompt: str = "Explique o que é inteligência artificial em 3 parágrafos.",
    runs: int = 5
) -> List[StreamMetrics]:
    """Testa streaming via WebSocket."""
    ws_url = f"{base_url}/v1/chat/stream"
    print(f"\n{'='*60}")
    print(f"TESTE WEBSOCKET STREAMING - {runs} execuções")
    print(f"{'='*60}")

    metrics_list = []

    for i in range(runs):
        print(f"\nExecução {i+1}/{runs}...")

        start_total = time.perf_counter()
        first_token_time = None
        token_times = []
        token_count = 0

        try:
            async with websockets.connect(ws_url) as ws:
                # Enviar mensagem
                await ws.send(json.dumps({
                    "message": prompt,
                    "model": model,
                    "max_tokens": 500,
                    "temperature": 0.7
                }))

                # Receber stream
                async for message in ws:
                    now = time.perf_counter()

                    try:
                        data = json.loads(message)

                        if first_token_time is None and data.get("type") == "chunk":
                            first_token_time = now
                            print(f"  Primeiro token: {(first_token_time - start_total)*1000:.1f}ms")

                        if data.get("type") == "chunk" and data.get("content"):
                            token_count += 1
                            token_times.append(now)
                        elif data.get("type") == "done":
                            break
                        elif data.get("type") == "error":
                            print(f"  Erro do servidor: {data.get('detail')}")
                            break

                    except json.JSONDecodeError:
                        pass

        except Exception as e:
            print(f"  Erro WebSocket: {e}")
            continue

        total_time = time.perf_counter() - start_total

        if first_token_time and token_count > 0:
            first_token_ms = (first_token_time - start_total) * 1000
            total_time_ms = total_time * 1000
            tps = token_count / total_time if total_time > 0 else 0

            latencies = []
            if len(token_times) > 1:
                for j in range(1, len(token_times)):
                    latencies.append((token_times[j] - token_times[j-1]) * 1000)

            metrics = StreamMetrics(
                first_token_ms=first_token_ms,
                total_tokens=token_count,
                total_time_ms=total_time_ms,
                tokens_per_second=tps,
                latency_per_token_ms=latencies
            )
            metrics_list.append(metrics)

            print(f"  Tokens: {token_count}")
            print(f"  Tempo total: {total_time_ms:.1f}ms")
            print(f"  Throughput: {tps:.1f} tokens/s")
            if latencies:
                print(f"  Latência média entre tokens: {statistics.mean(latencies):.1f}ms")
        else:
            print(f"  Falha: nenhum token recebido")

    return metrics_list


def print_summary(metrics_list: List[StreamMetrics], test_name: str):
    """Imprime resumo estatístico."""
    if not metrics_list:
        print(f"\n{test_name}: Nenhum resultado válido")
        return

    print(f"\n{'='*60}")
    print(f"RESUMO {test_name}")
    print(f"{'='*60}")

    first_tokens = [m.first_token_ms for m in metrics_list]
    throughputs = [m.tokens_per_second for m in metrics_list]
    total_tokens = [m.total_tokens for m in metrics_list]
    total_times = [m.total_time_ms for m in metrics_list]

    all_latencies = []
    for m in metrics_list:
        all_latencies.extend(m.latency_per_token_ms)

    print(f"Execuções válidas: {len(metrics_list)}")
    print(f"\nTime-to-First-Token (ms):")
    print(f"  Média: {statistics.mean(first_tokens):.1f}")
    print(f"  Mediana: {statistics.median(first_tokens):.1f}")
    print(f"  Min: {min(first_tokens):.1f}")
    print(f"  Max: {max(first_tokens):.1f}")
    print(f"  StdDev: {statistics.stdev(first_tokens):.1f}" if len(first_tokens) > 1 else "  StdDev: N/A")

    print(f"\nThroughput (tokens/s):")
    print(f"  Média: {statistics.mean(throughputs):.1f}")
    print(f"  Mediana: {statistics.median(throughputs):.1f}")
    print(f"  Min: {min(throughputs):.1f}")
    print(f"  Max: {max(throughputs):.1f}")

    print(f"\nTokens totais por execução:")
    print(f"  Média: {statistics.mean(total_tokens):.1f}")
    print(f"  Total: {sum(total_tokens)}")

    print(f"\nTempo total (ms):")
    print(f"  Média: {statistics.mean(total_times):.1f}")
    print(f"  Mediana: {statistics.median(total_times):.1f}")

    if all_latencies:
        print(f"\nLatência entre tokens (ms):")
        print(f"  Média: {statistics.mean(all_latencies):.1f}")
        print(f"  Mediana: {statistics.median(all_latencies):.1f}")
        print(f"  P95: {statistics.quantiles(all_latencies, n=20)[18]:.1f}" if len(all_latencies) >= 20 else "  P95: N/A")
        print(f"  StdDev: {statistics.stdev(all_latencies):.1f}" if len(all_latencies) > 1 else "  StdDev: N/A")


async def test_health(base_url: str = "http://localhost:5701"):
    """Testa health check."""
    print(f"\n{'='*60}")
    print(f"HEALTH CHECK")
    print(f"{'='*60}")

    async with httpx.AsyncClient(timeout=10.0) as client:
        start = time.perf_counter()
        try:
            resp = await client.get(f"{base_url}/health")
            elapsed = (time.perf_counter() - start) * 1000
            print(f"Status: {resp.status_code}")
            print(f"Resposta: {resp.json()}")
            print(f"Latência: {elapsed:.1f}ms")
            return resp.status_code == 200
        except Exception as e:
            print(f"Erro: {e}")
            return False


async def test_models(base_url: str = "http://localhost:5701"):
    """Lista modelos disponíveis."""
    print(f"\n{'='*60}")
    print(f"MODELOS DISPONÍVEIS")
    print(f"{'='*60}")

    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            resp = await client.get(f"{base_url}/v1/models")
            data = resp.json()
            models = data.get("data", [])
            for m in models:
                print(f"  - {m.get('id', 'unknown')}")
            return models
        except Exception as e:
            print(f"Erro: {e}")
            return []


async def main():
    print("🚀 MACHINA LIVE PERFORMANCE TEST")
    print("="*60)

    base_url = "http://localhost:5701"
    ws_url = "ws://localhost:5701"

    # Health check primeiro
    healthy = await test_health(base_url)
    if not healthy:
        print("❌ Servidor não está saudável. Inicie com: uv run jarvis serve")
        return

    # Listar modelos
    models = await test_models(base_url)
    if not models:
        print("⚠️ Nenhum modelo disponível")
        return

    # Usar primeiro modelo disponível ou qwen3.5:4b
    model = "qwen3.5:4b"
    model_ids = [m.get("id") for m in models]
    if model not in model_ids and model_ids:
        model = model_ids[0]
        print(f"Usando modelo: {model}")

    prompt = "Explique o que é inteligência artificial em 3 parágrafos detalhados."
    runs = 3

    # Teste REST Streaming
    rest_metrics = await test_rest_streaming(base_url, model, prompt, runs)
    print_summary(rest_metrics, "REST STREAMING (SSE)")

    # Teste WebSocket Streaming
    ws_metrics = await test_websocket_streaming(ws_url, model, prompt, runs)
    print_summary(ws_metrics, "WEBSOCKET STREAMING")

    # Comparação
    if rest_metrics and ws_metrics:
        print(f"\n{'='*60}")
        print("COMPARAÇÃO REST vs WEBSOCKET")
        print(f"{'='*60}")
        rest_ftt = statistics.mean([m.first_token_ms for m in rest_metrics])
        ws_ftt = statistics.mean([m.first_token_ms for m in ws_metrics])
        rest_tps = statistics.mean([m.tokens_per_second for m in rest_metrics])
        ws_tps = statistics.mean([m.tokens_per_second for m in ws_metrics])

        print(f"First Token - REST: {rest_ftt:.1f}ms | WS: {ws_ftt:.1f}ms | Diff: {ws_ftt - rest_ftt:+.1f}ms")
        print(f"Throughput  - REST: {rest_tps:.1f} t/s | WS: {ws_tps:.1f} t/s | Diff: {ws_tps - rest_tps:+.1f} t/s")

        if ws_ftt < rest_ftt:
            print("✅ WebSocket mais rápido no first-token")
        else:
            print("✅ REST mais rápido no first-token")


if __name__ == "__main__":
    asyncio.run(main())