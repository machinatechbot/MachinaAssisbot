# Mapa de funções da UI Machina

Este documento alinha os controles do dashboard às funções reais do
OpenJarvis e define o contrato mínimo para a migração da interface.

## Controles do dashboard

| Controle | Rota / função atual | Estado |
|---|---|---|
| `VOICE CHAT` | `/?mode=voice` → Chat → entrada de voz | Pré-conectado; depende de permissão e backend |
| `TEXT CHAT` | `/` → `ChatPage` | Existente |
| `AUTO-REPAIR` | `/auto-repair` → diagnóstico + reset de inferência Tauri | Compatibilidade criada |
| `INTERNAL APPS` | `/internal-apps` → hub das funções existentes | Compatibilidade criada |
| `SETTINGS` | `/settings` → configurações | Existente |

O componente `MachinaDashboard` recebe `MachinaDashboardAction` e dispara
uma ação tipada. A página real traduz essa ação para uma rota com
`useNavigate`. O preview standalone mantém o mesmo contrato, mas usa estados
locais para demonstração.

## Funções existentes do OpenJarvis

| Área | Funções disponíveis |
|---|---|
| Chat | Conversas, modelos, streaming, Deep Research, memória, ferramentas, voz e leitura das respostas |
| Dashboard | Energia, potência, tokens, requests, custos e telemetria |
| Agents | Criar, pausar, executar, recuperar, editar, excluir, canais, tarefas, ferramentas, aprendizado e traces |
| Data Sources | Conectores, OAuth, sincronização, memória, busca e indexação |
| Logs | Eventos locais e diagnóstico da sessão |
| Settings | Tema, API, modelos, voz, inferência, credenciais, timezone e atualização |
| Get Started | Configuração inicial e seleção da fonte de inferência |

## Status da migração da home

| Item | Estado atual |
|---|---|
| Protótipo HUD standalone | Implementado |
| Dashboard real em `/dashboard` | Implementado |
| Rotas de compatibilidade | Implementadas |
| `VOICE CHAT` com auto-início | Pré-conectado, sujeito a permissões do navegador/Tauri |
| Dados reais do dashboard | Integrados por `fetchEnergy()` e `fetchTelemetry()` |
| Dashboard como home `/` | Ainda não promovido |
| Chat em rota explícita `/chat` | Ainda não promovido |
| Testes de navegação e acessibilidade | Pendentes |

## Contrato de compatibilidade

Os novos controles devem:

1. usar ações tipadas em `MachinaDashboardAction`;
2. navegar por rotas do React Router;
3. reutilizar APIs de `frontend/src/lib/api.ts`;
4. não chamar comandos Rust diretamente pelo componente visual;
5. preservar o fallback de navegador quando uma função é exclusiva do Tauri;
6. manter dados simulados apenas no preview standalone;
7. usar os valores reais da API na rota `/dashboard`.

## Tauri / Rust

O frontend é compilado pelo comando `npm run build:tauri`, configurado em
`frontend/src-tauri/tauri.conf.json`. A saída fica em `frontend/dist` e é
consumida pelo Tauri.

As funções exclusivas do desktop usam `isTauri()` e `invoke()` em
`frontend/src/lib/api.ts`. O browser continua funcionando sem essas funções:

- `resetInferenceSource()` retorna erro fora do Tauri;
- `checkHealth()` possui fallback HTTP;
- os controles nativos ficam desabilitados no navegador;
- o preview standalone não inicializa setup, comandos Rust ou backend.

Antes de publicar uma versão desktop, validar:

```bash
cd frontend
npm run build:tauri

cd src-tauri
cargo check
```

Também executar a compilação desktop sem instalador:

```bash
cd frontend
npm run tauri build -- --debug --no-bundle
```

Antes da promoção para `/`, validar manualmente:

- navegação de cada controle do dashboard;
- retorno ao Chat e preservação da conversa;
- permissões de voz e fallback quando o backend não está disponível;
- `/auto-repair` no navegador e no Tauri;
- `/internal-apps` e todas as páginas do hub;
- layout em janela desktop mínima e em telas estreitas;
- foco, teclado, contraste e `prefers-reduced-motion`.
