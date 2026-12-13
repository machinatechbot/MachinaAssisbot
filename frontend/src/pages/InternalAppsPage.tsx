import { useNavigate } from 'react-router';
import {
  BarChart3,
  Bot,
  Database,
  MessageSquare,
  ScrollText,
  Settings,
} from 'lucide-react';

const APPS = [
  {
    path: '/',
    title: 'Chat',
    description: 'Conversas, modelos, pesquisa profunda e entrada por voz.',
    icon: MessageSquare,
  },
  {
    path: '/dashboard',
    title: 'Dashboard',
    description: 'Telemetria de energia, tokens, requests e estado do Machina.',
    icon: BarChart3,
  },
  {
    path: '/agents',
    title: 'Agents',
    description: 'Agentes gerenciados, tarefas, canais, ferramentas e aprendizado.',
    icon: Bot,
  },
  {
    path: '/data-sources',
    title: 'Data Sources',
    description: 'Conectores, memória, sincronização e fontes de conhecimento.',
    icon: Database,
  },
  {
    path: '/logs',
    title: 'Logs',
    description: 'Eventos locais do aplicativo e diagnóstico operacional.',
    icon: ScrollText,
  },
  {
    path: '/settings',
    title: 'Settings',
    description: 'Modelos, voz, tema, API, credenciais e configurações locais.',
    icon: Settings,
  },
] as const;

export function InternalAppsPage() {
  const navigate = useNavigate();

  return (
    <div className="flex-1 overflow-y-auto px-6 py-10">
      <div className="mx-auto max-w-5xl">
        <header className="mb-7">
          <p className="hud-label">MACHINA // APPLICATION MATRIX</p>
          <h1 className="mt-2 text-2xl font-semibold" style={{ color: 'var(--color-text)' }}>
            Internal Apps
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            Hub de compatibilidade para as funções já disponíveis no OpenJarvis.
          </p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {APPS.map(({ path, title, description, icon: Icon }) => (
            <button
              key={path}
              type="button"
              onClick={() => navigate(path)}
              className="hud-panel cursor-pointer p-5 text-left"
              style={{ color: 'var(--color-text)' }}
            >
              <Icon size={22} style={{ color: 'var(--color-accent)' }} />
              <h2 className="mt-4 text-sm font-semibold">{title}</h2>
              <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                {description}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
