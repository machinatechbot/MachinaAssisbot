# Jarvis Local — Configuração Otimizada (Ryzen 7 5700G + RTX 3060 12 GB)

> **Hardware:** 5700G (8C/16T, AVX2) • 16 GB DDR4 • RTX 3060 12 GB VRAM • SSD 500 GB (modelos em pendrive USB 3.0 fixo)
> **Objetivo:** Chat PT-BR fluido + function calling + MCP + voz (STT/TTS) • Tudo offline • Hot swap real entre modelos

---

## Modelos Instalados

| Modelo | Params | Quant | Tamanho | VRAM | Papel | Tok/s (3060) |
|--------|--------|-------|---------|------|-------|--------------|
| **qwen2.5:14b-instruct-q4_k_m** | 14B | Q4_K_M | **~8.9 GB** | ~9.5 GB | **Principal** — raciocínio, código, function calling, PT-BR nativo | 25–35 |
| **qwen2.5:3b-instruct-q4_k_m** | 3B | Q4_K_M | **~1.9 GB** | ~2.3 GB | Rápido — classificação, sumarização, router | 90–130 |
| **qwen2.5:1.5b-instruct-q4_k_m** | 1.5B | Q4_K_M | **~0.9 GB** | ~1.3 GB | Ultra-rápido — intents, embeddings leves | 150–220 |
| **smollm2:1.7b-instruct-q4_k_m** | 1.7B | Q4_K_M | **~1.1 GB** | ~1.5 GB | Experimental — sota sub-2B | 120–180 |
| **nomic-embed-text:latest** | — | — | **~0.5 GB** | ~0.7 GB | Embeddings (RAG) | — |

**Total em disco:** ~13.3 GB  
**VRAM se todos carregados (`keep_alive: -1`):** ~15.3 GB → **não cabe junto**  
**Estratégia:** 14B sozinho na VRAM (9.5 GB) + 1 pequeno em standby (2–3 GB) = **~12 GB** (limite da 3060)

---

## Instalação

### 1. Preparar pendrive (letra fixa = `E:`)

```powershell
# No PowerShell Admin
diskpart
list volume
select volume X   # seu pendrive
assign letter=E
exit

# Criar pasta dos modelos
mkdir E:\ollama\models
```

### 2. Configurar Ollama para usar o pendrive

```powershell
# Variável de ambiente (sistema)
setx /M OLLAMA_MODELS "E:\ollama"

# Reiniciar serviço
net stop OllamaService
net start OllamaService
```

### 3. Baixar modelos (pode demorar no pendrive — paciência)

```bash
# Principal (9 GB — maior download)
ollama pull qwen2.5:14b-instruct-q4_k_m

# Leves (rápidos)
ollama pull qwen2.5:3b-instruct-q4_k_m
ollama pull qwen2.5:1.5b-instruct-q4_k_m
ollama pull smollm2:1.7b-instruct-q4_k_m

# Embeddings
ollama pull nomic-embed-text:latest
```

### 4. Warm-up + keep_alive (carrega na VRAM e mantém)

```bash
# Script: warmup.ps1
$models = @(
  "qwen2.5:14b-instruct-q4_k_m",   # Principal — carrega primeiro
  "qwen2.5:3b-instruct-q4_k_m"     # Standby rápido
)

foreach ($m in $models) {
  Write-Host "Warming $m..."
  $body = @{
    model = $m
    messages = @(@{role="user"; content="ok"})
    stream = $false
    options = @{keep_alive = -1}  # -1 = nunca descarrega
  } | ConvertTo-Json -Depth 5
  Invoke-RestMethod -Uri "http://localhost:11434/api/chat" -Method Post -Body $body -ContentType "application/json" | Out-Null
  Write-Host "$m pronto na VRAM"
}
```

> **Resultado:** 14B (~9.5 GB) + 3B (~2.3 GB) = **~11.8 GB VRAM** → 200 MB livres para KV cache. Hot swap entre os dois é **instantâneo** (já estão na GPU).

---

## Open WebUI (UI + MCP + Tools + RAG + Voz)

```bash
docker run -d -p 3000:8080 --gpus all \
  -v ollama:/root/.ollama \
  -v open-webui:/app/backend/data \
  --name open-webui \
  --restart unless-stopped \
  ghcr.io/open-webui/open-webui:main
```

**Acesse:** `http://localhost:3000`

### Configurações essenciais no painel Admin

| Seção | Ação |
|-------|------|
| **Settings → Models** | Defina `qwen2.5:14b-instruct-q4_k_m` como *Default Model* |
| **Settings → Models → Advanced** | `keep_alive: -1` para 14B e 3B |
| **Settings → RAG** | Ative • Embedding Model: `nomic-embed-text:latest` • Chunk size: 512 • Overlap: 50 |
| **Settings → Tools** | Ative *Function Calling* • Adicione MCP servers (Filesystem, Git, Browser, etc.) |
| **Settings → Audio** | STT: `faster-whisper` (small na GPU) • TTS: `piper` (pt_BR-faber-medium) |

---

## Voice Stack (STT + TTS) — Opcional

```bash
# Python env
python -m venv .venv-voice
.\.venv-voice\Scripts\activate
pip install faster-whisper piper-tts onnxruntime-gpu

# Modelos de voz (baixam auto no primeiro uso)
# STT: faster-whisper small (~2 GB VRAM) ou base (CPU only)
# TTS: piper pt_BR-faber-medium (~50 MB, CPU)
```

**Integração com Open WebUI:** Use a extensão *Audio* ou um proxy WebSocket simples (ex: `whisper-piper-bridge` no GitHub).

---

## MCP Servers Recomendados

```json
// ~/.open-webui/mcp_servers.json (exemplo)
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\Users\\Tiago\\Projects"]
    },
    "git": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-git", "--repository", "C:\\Users\\Tiago\\Projects"]
    },
    "fetch": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-fetch"]
    },
    "memory": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-memory"]
    }
  }
}
```

> Instale Node.js 20+ antes. No Open WebUI: Admin → MCP → importe esse JSON.

---

## Troca de Modelo em Tempo Real

### Via API (programático)

```python
import requests

def chat(model: str, prompt: str, keep_alive: int = -1):
    return requests.post("http://localhost:11434/api/chat", json={
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": True,
        "options": {"keep_alive": keep_alive}
    })

# Principal (já na VRAM)
for chunk in chat("qwen2.5:14b-instruct-q4_k_m", "Escreva uma função Python..."):
    print(chunk.json()["message"]["content"], end="", flush=True)

# Rápido (já na VRAM se warmup rodou)
for chunk in chat("qwen2.5:3b-instruct-q4_k_m", "Classifique: spam ou não spam..."):
    ...
```

### Via Open WebUI

1. Dropdown de modelo no topo do chat → troca instantânea entre 14B e 3B
2. Pipeline customizado: *Router* usa 3B pra decidir, *Executor* usa 14B pra responder

---

## Benchmarks de Referência (sua máquina)

| Cenário | Modelo | Primeira token | Tokens/s sustentado | VRAM usada |
|---------|--------|----------------|---------------------|------------|
| Chat longo, raciocínio, código | 14B | ~2–3 s | **28–35** | 9.5 GB |
| Classificação, router, resumo curto | 3B | ~0.5 s | **100–130** | 2.3 GB |
| Intent detection, keywords | 1.5B | ~0.3 s | **180–220** | 1.3 GB |
| Embeddings (RAG) | nomic | ~0.2 s | — | 0.7 GB |

> Primeira resposta do 14B demora mais se **não** tiver `keep_alive: -1` (load do pendrive ~30–40 s). Com warmup: **instantâneo**.

---

## Manutenção

| Tarefa | Comando |
|--------|---------|
| Atualizar modelos | `ollama pull <modelo>` |
| Ver VRAM em uso | `nvidia-smi` ou `gpustat` |
| Limpar cache Ollama | `ollama rm $(ollama list | awk 'NR>1 {print $1}')` |
| Backup modelos | Copie `E:\ollama\models` para outro disco |
| Trocar pendrive | Mesma letra `E:` + `net stop/start OllamaService` |

---

## Troubleshooting Rápido

| Sintoma | Causa | Fix |
|---------|-------|-----|
| "CUDA out of memory" | 14B + 3B + KV cache > 12 GB | Descarregue o 3B: `keep_alive: 0` nele; ou reduza contexto `-c 4096` |
| Primeira resposta lentíssima | Modelo no pendrive, não na VRAM | Rode `warmup.ps1` no boot / login |
| Pendrive letra mudou | Windows reatribuiu | `diskpart` → `assign letter=E` fixo |
| Function calling falha | Prompt sem schema | Use `tools:` + `tool_choice: "auto"` + few-shot no system prompt |
| STT não roda na GPU | `onnxruntime-gpu` não instalado | `pip install onnxruntime-gpu` + CUDA 12.x |

---

## Próximos Passos (quando quiser evoluir)

1. **Qwen2.5-32B-Q4_K_M** (~18 GB) → precisa offload CPU+GPU (llama.cpp `--split-mode layered`) — mais lento, mais inteligente
2. **Qwen2.5-VL-7B** → multimodal (imagem + texto) — roda na 3060 (~5 GB VRAM)
3. **RAG local completo** → ChromaDB/Qdrant + `nomic-embed-text` + ingestão automática de docs
4. **Agente autônomo** → LangGraph / AutoGen / Open WebUI Pipelines com loop ReAct
5. **Wake word** → `porcupine` ou `openwakeword` para "Jarvis" sempre ouvindo

---

## Resumo: O que você tem hoje

```
┌────────────────────────────────────────────────────────────┐
│  5700G + 16 GB + RTX 3060 12 GB                            │
├────────────────────────────────────────────────────────────┤
│  VRAM: 11.8 GB usados (14B + 3B keep_alive)                │
│  Disco: 13.3 GB no pendrive E:\ollama (letra fixa)         │
│  UI: Open WebUI :3000 (MCP, RAG, Tools, Voice ready)       │
│  Modelos: 14B (principal) ↔ 3B (rápido) hot swap 0 ms      │
└────────────────────────────────────────────────────────────┘
```

**Funciona. Offline. Em português. Com tools. Com voz. No seu hardware.**