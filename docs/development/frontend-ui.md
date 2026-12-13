---
title: Interface frontend
description: Linguagens, frameworks e padrões usados para criar e customizar a interface do OpenJarvis
---

# Interface frontend

Este documento explica a tecnologia usada pela interface web e desktop do
OpenJarvis e onde alterar o código quando você quiser criar uma interface
customizada.

## Resumo

A interface é uma aplicação **React** escrita em **TypeScript/TSX**. O projeto
usa **Vite** para desenvolvimento e compilação, **Tailwind CSS 4** para estilos,
**shadcn/ui** e **Base UI** para componentes acessíveis e **Zustand** para o
estado global.

| Tecnologia | Uso na interface |
|---|---|
| React 19 | Componentes, renderização e estados |
| TypeScript / TSX | Tipagem e implementação dos componentes |
| Vite | Servidor de desenvolvimento, build e proxy da API |
| Tailwind CSS 4 | Utilitários de estilo e classes responsivas |
| shadcn/ui | Padrão visual e componentes reutilizáveis |
| Base UI | Primitives acessíveis usados pelos componentes |
| Zustand | Estado global da aplicação |
| React Router | Rotas e navegação |
| Lucide React | Ícones |
| Tauri 2 | Empacotamento da interface como aplicativo desktop |

O diretório ativo da interface é `frontend/`. O código principal fica em
`frontend/src/`.

## Linguagem da interface

A linguagem de implementação é **TypeScript dentro de arquivos `.tsx`**:

- `.tsx` contém a estrutura JSX/HTML da interface e a lógica React;
- `.ts` contém funções, tipos, APIs e estado que não precisam renderizar JSX;
- `.css` contém os tokens de design, estilos globais e integrações do Tailwind;
- `.json` contém dependências e configurações.

A interface exibida ao usuário está, em grande parte, em **inglês**. Para
traduzir ou adaptar o produto para português, os textos devem ser alterados
nos componentes e páginas — não existe, atualmente, um sistema central de
tradução/i18n.

## Estrutura principal

```text
frontend/
├── src/
│   ├── main.tsx              # Inicialização React
│   ├── App.tsx               # Rotas e composição global
│   ├── index.css             # Tokens e estilos globais
│   ├── components/           # Componentes reutilizáveis
│   │   ├── ui/               # Botões, dialogs, inputs e outros primitives
│   │   ├── Chat/             # Componentes da conversa
│   │   ├── Sidebar/          # Navegação lateral
│   │   └── Desktop/          # Componentes específicos do desktop
│   ├── pages/                # Páginas completas
│   ├── lib/                  # API, store, utilitários e analytics
│   └── styles/
│       └── shadcn.css        # Variáveis do shadcn/ui
├── package.json
├── vite.config.ts
└── components.json           # Configuração do shadcn/ui
```

### Rotas atuais da migração Machina

| Rota | Página | Uso |
|---|---|---|
| `/` | `ChatPage` | Chat atual; continuará disponível durante a migração |
| `/dashboard` | `DashboardPage` | Dashboard HUD Machina com telemetria real |
| `/settings` | `SettingsPage` | Configurações do OpenJarvis |
| `/agents` | `AgentsPage` | Agentes, tarefas, canais e aprendizado |
| `/data-sources` | `DataSourcesPage` | Conectores, memória e sincronização |
| `/logs` | `LogsPage` | Eventos e diagnóstico |
| `/auto-repair` | `AutoRepairPage` | Diagnóstico e recuperação nativa segura |
| `/internal-apps` | `InternalAppsPage` | Hub de compatibilidade das funções existentes |
| `/get-started` | `GetStartedPage` | Configuração inicial |

A home atual ainda é o Chat em `/`. A promoção do dashboard para `/` é uma
fase futura do roadmap; quando ela ocorrer, o Chat deverá permanecer em uma
rota explícita, por exemplo `/chat`, para não quebrar links e automações.

### Fluxo de inicialização

1. `frontend/src/main.tsx` cria a raiz React.
2. `frontend/src/App.tsx` define as rotas e componentes globais.
3. `frontend/src/components/Layout.tsx` monta o layout principal.
4. `frontend/src/pages/` contém as telas acessadas pelas rotas.
5. `frontend/src/lib/store.ts` guarda o estado compartilhado.

## Estilos e tema

Os estilos são definidos principalmente por:

- `frontend/src/index.css` — tokens de cor, tipografia, raio, sombras e estilos
  globais;
- classes Tailwind nos componentes `.tsx`;
- `frontend/src/styles/shadcn.css` — variáveis usadas pelos componentes
  shadcn/ui.

O tema claro/escuro é controlado pelas classes `light` e `dark` no elemento
`html`. Os tokens usam variáveis CSS como `--color-bg`, `--color-accent`,
`--color-text` e `--color-border`. Isso permite customizar a aparência sem
alterar todos os componentes.

Exemplo de uso em um componente:

```tsx
<button className="rounded-lg bg-[var(--color-accent)] px-4 py-2 text-white">
  Confirmar
</button>
```

Para uma identidade visual nova, comece alterando os tokens em
`frontend/src/index.css` e as variáveis de `frontend/src/styles/shadcn.css`.

## Componentes

Os componentes reutilizáveis ficam em `frontend/src/components/`. Os
componentes básicos do shadcn/ui ficam em `frontend/src/components/ui/`.

Ao criar uma interface customizada:

1. Reutilize componentes existentes quando possível.
2. Crie componentes pequenos e específicos em `components/`.
3. Coloque cada tela completa em `pages/`.
4. Use os tokens CSS em vez de cores fixas.
5. Preserve os estados de foco, hover, disabled e erro.
6. Teste o tema claro e o tema escuro.

Exemplo de componente customizado:

```tsx
interface StatusCardProps {
  title: string;
  value: string;
}

export function StatusCard({ title, value }: StatusCardProps) {
  return (
    <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <p className="text-sm text-[var(--color-text-secondary)]">{title}</p>
      <strong className="text-2xl text-[var(--color-text)]">{value}</strong>
    </section>
  );
}
```

## Estado e dados

O estado global é gerenciado pelo Zustand em `frontend/src/lib/store.ts`.
Componentes podem selecionar apenas o dado necessário:

```tsx
const selectedModel = useAppStore((state) => state.selectedModel);
```

As chamadas ao backend ficam em `frontend/src/lib/api.ts`. A interface
normalmente usa a API local por meio do proxy configurado no Vite.

## Adicionando uma página customizada

Para criar uma nova tela:

1. Crie o componente em `frontend/src/pages/MinhaPagina.tsx`.
2. Importe-o em `frontend/src/App.tsx`.
3. Adicione uma rota em `<Routes>`.
4. Adicione o item de navegação em `frontend/src/components/Sidebar/Sidebar.tsx`.
5. Use os componentes e tokens existentes.

Exemplo de rota:

```tsx
<Route path="minha-pagina" element={<MinhaPagina />} />
```

## Desenvolvimento

Execute os comandos dentro da pasta `frontend/`:

```bash
cd frontend
npm install
npm run dev
```

O servidor de desenvolvimento normalmente fica em
`http://localhost:5173`.

Comandos úteis:

```bash
npm run dev       # Desenvolvimento
npm run build     # Verificação TypeScript + build de produção
npm run preview   # Visualizar o build
npm test          # Executar testes Vitest
npm run dev:machina-dashboard
                  # Preview standalone do dashboard Machina
npm run build:tauri
                  # Build exato usado pelo Tauri
```

## Desktop

A mesma interface React é usada no aplicativo desktop por meio do Tauri.
Arquivos relacionados ao desktop ficam em `frontend/src-tauri/`.

O Tauri fornece o contêiner nativo e integrações do sistema, enquanto o
conteúdo visual continua sendo React/TSX. Para uma customização visual,
normalmente você altera `frontend/src/`, não o código Rust.

O build Tauri usa `npm run build:tauri` e consume `frontend/dist`. Funções
exclusivas do desktop devem ficar em `frontend/src/lib/api.ts`, usando
`isTauri()` e `invoke()`, nunca chamadas Rust diretamente no componente visual.
No navegador, essas funções devem oferecer um fallback ou indicar claramente
que a capacidade está disponível somente no desktop.

## Recomendações para uma interface customizada

- Comece pelos tokens em `index.css` antes de redesenhar componentes.
- Preserve a estrutura de rotas do `App.tsx`.
- Use `components/ui/` para controles consistentes.
- Mantenha textos em um único arquivo ou módulo quando quiser internacionalizar
  a interface no futuro.
- Evite adicionar uma nova biblioteca de componentes sem necessidade.
- Use testes Vitest para mudanças de comportamento e verifique o build
  TypeScript antes de entregar.
- Faça a validação em desktop e navegador, pois o Tauri usa a mesma interface
  com capacidades nativas adicionais.

## Ambiente de teste do dashboard Machina

O dashboard visual do Machina usa o mesmo componente React da rota
`/dashboard`, mas pode ser validado sem iniciar o Tauri ou o backend do
OpenJarvis:

```bash
cd frontend
npm run dev:machina-dashboard
```

O Vite abre o ambiente em
`http://127.0.0.1:5173/machina-dashboard-preview.html`.

Esse ambiente é deliberadamente independente do Tauri:

- usa dados simulados e não chama a API;
- usa o avatar 3D existente em `frontend/public/machina.glb`;
- não executa setup desktop, comandos Rust ou chamadas nativas;
- permite validar o layout, responsividade, foco, hover e animações no
  navegador.

Os arquivos principais são:

- `frontend/src/components/MachinaDashboard.tsx` — componente reutilizável;
- `frontend/src/components/MachinaDashboard.css` — estilo HUD responsivo;
- `frontend/src/pages/DashboardPage.tsx` — adaptador da rota real;
- `frontend/src/machina-dashboard-preview.tsx` — entrada do teste;
- `frontend/machina-dashboard-preview.html` — página standalone.

O contrato de ações está em `MachinaDashboardAction`. A página real
`DashboardPage` traduz essas ações para rotas com `useNavigate`; o preview
standalone usa estados locais apenas para demonstração.

Na rota real `/dashboard`, `DashboardPage` usa `fetchEnergy()` e
`fetchTelemetry()` da API centralizada. Os valores são atualizados a cada
cinco segundos e continuam usando o mesmo formato de autenticação e proxy
definido em `frontend/src/lib/api.ts`. Para testar com o backend local, execute
`npm run dev` e acesse `/dashboard`; o preview permanece disponível em
`/machina-dashboard-preview.html`.

O roadmap completo da migração da home está em
[roadmap.md](./roadmap.md), e o mapa de funções em
[machina-ui-function-map.md](./machina-ui-function-map.md).
