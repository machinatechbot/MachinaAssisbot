# Arquitetura do Projeto OpenJarvis/Machina

## Estrutura Principal

```
C:\OpenJarvis-main\                  # RAIZ DO PROJETO (única)
├── frontend/                        # UI React + Tauri Desktop
│   ├── src/                         # Código fonte React
│   │   ├── components/              # Componentes UI reutilizáveis
│   │   ├── pages/                   # Páginas principais
│   │   ├── lib/                     # APIs, hooks, utils
│   │   └── App.tsx                  # Rotas principais
│   └── src-tauri/                   # Backend Rust (Tauri)
├── rust/                            # Bibliotecas Rust compartilhadas
├── src/                             # Backend Python principal
├── desktop/                         # Scripts e configuração desktop
└── configs/                         # Configurações do sistema
```

## Regras de Navegação

- **Caminho correto:** `C:\OpenJarvis-main\`
- **Não usar:** `C:\OpenJarvis-main\MachinaAssisbot\` (arquivo obsoleto)
- **Comando de build:** `cd frontend && npm run tauri build`
- **Executável:** `frontend/src-tauri/target/x86_64-pc-windows-msvc/release/machina-desktop.exe`

## Referências

| Tipo | Localização |
|------|-------------|
| Dashboard (UI) | `frontend/src/pages/DashboardPage.tsx` |
| Machina Dashboard | `frontend/src/components/MachinaDashboard.tsx` |
| Tauri Backend | `frontend/src-tauri/src/` |
| APIs | `frontend/src/lib/api.ts` |
| Config | `configs/` |
| Docs | `docs/` |

## Comandos Úteis

```bash
# Build desktop
cd C:\OpenJarvis-main\frontend && npm run tauri build

# Dev server
cd C:\OpenJarvis-main\frontend && npm run dev

# Lint
cd C:\OpenJarvis-main && python -m ruff check .
```

## Clean Build Process

**Antes de cada build de release:**
1. Limpe `frontend/src-tauri/target/` para evitar artefatos stale:
   ```bash
   rm -rf frontend/src-tauri/target/release/*
   # ou
   rd /s /q frontend\src-tauri\target\release
   ```
2. Mate processos dev server em portas 5173/5174:
   ```powershell
   Get-Process -Name "vite" | Stop-Process -Force
   taskkill /f /im node.exe /fi "WINDOWTITLE eq *vite*"
   ```
3. **Dev server única porta:** use **apenas 5173**; se 5174 estiver rodando, mate antes (`taskkill /f /im node.exe /fi "WINDOWTITLE eq *vite*"`)
4. Compile sempre a partir da raiz `C:\OpenJarvis-main`

## Regras Anti-Duplicação (Obrigatórias)

- **Pasta única ativa:** `C:\OpenJarvis-main\` — nunca criar cópias paralelas
- **Git:** `MachinaAssisbot/` removido via `git rm --cached` + adicionado ao `.gitignore`
- **Build:** sempre `cd frontend && npm run tauri build` a partir da raiz
- **Executável válido:** `frontend/src-tauri/target/x86_64-pc-windows-msvc/release/machina-desktop.exe`
- **Limpeza pré-build:** `target/release/*` + matar vite (5173/5174) + `dist/` antigo se necessário

## Resolução de Problemas

### Neural Frame não aparece
- Verifique `.machina-neural-frame` em Chrome DevTools (inspecione a coluna esquerda)
- Confirme que `.machina-dashboard-shell` tem `height: 100%` (não `calc(100vh - 24px)`)
- Ajuste CSS se houver viewport height mismatch

### Build inconsistente
- `MachinaAssisbot` foi removido do git (git rm --cached, adicionado ao .gitignore)
- Commits futuros devem ser feitos apenas em `C:\OpenJarvis-main`

## Atualizações Recentes

- **CSS Fix:** `height: calc(100vh - 24px)` → `height: 100%` em `.machina-dashboard-shell`
- **Git Cleanup:** `MachinaAssisbot` removido do rastreamento e adicionado ao .gitignore
- **Build Release:** Executável gerado em `frontend/src-tauri/target/x86_64-pc-windows-msvc/release/machina-desktop.exe`

## Nota Importante

**Não manter duas pastas paralelas.** Se precisar de workspace separado, use subpastas com nomes claros como:
- `project/` (código ativo)
- `project-backup/` (backup)
- `project-archive/` (arquivado)

Mantenha APENAS UMA pasta ativa como ponto de referência.