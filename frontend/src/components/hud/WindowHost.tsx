import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { ErrorBoundary } from '../ErrorBoundary';
import { ChatPage } from '../../pages/ChatPage';
import { SettingsPage } from '../../pages/SettingsPage';
import { AgentsPage } from '../../pages/AgentsPage';
import { DataSourcesPage } from '../../pages/DataSourcesPage';
import { LogsPage } from '../../pages/LogsPage';
import { AutoRepairPage } from '../../pages/AutoRepairPage';
import { InternalAppsPage } from '../../pages/InternalAppsPage';
import { getTtsLevel } from '../../lib/ttsLevel';
import { useTtsStore } from '../../lib/tts';
import './windowHost.css';

export type HudWindowId = 'chat' | 'voice' | 'repair' | 'apps' | 'settings' | 'agents' | 'data' | 'logs';

const TABS: { id: HudWindowId; label: string; path: string }[] = [
  { id: 'chat', label: 'CHAT', path: '/chat' },
  { id: 'agents', label: 'AGENTES', path: '/agents' },
  { id: 'data', label: 'DADOS', path: '/data-sources' },
  { id: 'logs', label: 'LOGS', path: '/logs' },
  { id: 'repair', label: 'AUTO-REPARO', path: '/auto-repair' },
  { id: 'apps', label: 'APPS', path: '/internal-apps' },
  { id: 'settings', label: 'CONFIGURAÇÕES', path: '/settings' },
];

function initialPath(id: HudWindowId): string {
  if (id === 'voice') return '/chat?mode=voice';
  return TABS.find((t) => t.id === id)?.path ?? '/chat';
}

/** Faixa de onda do TTS no topo do popup de chat (mesma fonte de áudio do HUD). */
function MiniWave() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const hist: number[] = Array.from({ length: 300 }, () => 0.015);
    let raf = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      const speaking = useTtsStore.getState().state === 'speaking';
      const real = speaking ? getTtsLevel() : 0;
      const v = speaking ? (real ?? 0.2 + 0.5 * Math.abs(Math.sin(t * 0.02) * Math.sin(t * 0.0071 + 1))) : 0.012 + Math.random() * 0.02;
      hist.push(v);
      hist.shift();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      const r = c.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * d));
      const h = Math.max(1, Math.round(r.height * d));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const x = c.getContext('2d');
      if (!x) return;
      x.clearRect(0, 0, w, h);
      const bw = 3 * d;
      const n = Math.floor(w / bw);
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#b9f6ff');
      g.addColorStop(0.5, '#3fb8e8');
      g.addColorStop(1, '#b9f6ff');
      x.fillStyle = g;
      for (let i = 0; i < n; i++) {
        const lv = hist[hist.length - n + i] ?? 0.01;
        const bh = Math.max(1.5 * d, Math.min(1, lv * 1.7) * (h * 0.46));
        x.fillRect(i * bw, h / 2 - bh, bw * 0.55, bh * 2);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="mwin-wave">
      <canvas ref={ref} aria-hidden="true" />
    </div>
  );
}

function PathReporter({ onPath }: { onPath: (path: string) => void }) {
  const { pathname } = useLocation();
  useEffect(() => onPath(pathname), [pathname, onPath]);
  return null;
}

/**
 * Conteúdo da janela numa raiz React própria: as páginas do Machina precisam de
 * um roteador, e o app já tem um BrowserRouter (um Router dentro de outro dá
 * erro). Com a raiz separada cada janela usa seu MemoryRouter, e links internos
 * das páginas trocam o conteúdo da janela, não a tela inteira.
 */
function WindowContent({ open, onPath }: { open: HudWindowId; onPath: (path: string) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<Root | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const root = createRoot(el);
    rootRef.current = root;
    return () => {
      rootRef.current = null;
      // desmontar fora do ciclo de render atual evita avisos do React
      window.setTimeout(() => root.unmount(), 0);
    };
  }, []);

  useEffect(() => {
    rootRef.current?.render(
      <ErrorBoundary>
        <MemoryRouter initialEntries={[initialPath(open)]}>
          <PathReporter onPath={onPath} />
          <Routes>
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/agents" element={<AgentsPage />} />
            <Route path="/data-sources" element={<DataSourcesPage />} />
            <Route path="/logs" element={<LogsPage />} />
            <Route path="/auto-repair" element={<AutoRepairPage />} />
            <Route path="/internal-apps" element={<InternalAppsPage />} />
            <Route path="/" element={null} />
            <Route path="*" element={<Navigate to="/chat" replace />} />
          </Routes>
        </MemoryRouter>
      </ErrorBoundary>,
    );
  }, [open, onPath]);

  return <div ref={hostRef} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }} />;
}

interface WindowHostProps {
  open: HudWindowId | null;
  onSelect: (id: HudWindowId) => void;
  onClose: () => void;
}

/**
 * Janela pop-up sobre a dashboard. Cada aba do Machina (Chat, Configurações,
 * Agentes, Dados, Logs, Auto-repair, Apps) abre aqui, sem sair da visão principal.
 * As páginas existentes rodam num roteador em memória próprio, então links
 * internos delas trocam o conteúdo da janela em vez de trocar a tela inteira.
 */
export function WindowHost({ open, onSelect, onClose }: WindowHostProps) {
  const [path, setPath] = useState('');
  const [visit, setVisit] = useState(0); // refaz o conteúdo ao clicar numa aba
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // diálogos e listas abertos na janela tratam o Esc primeiro
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Links das páginas para "/" significam voltar à dashboard.
  useEffect(() => {
    if (path !== '/') return;
    setPath('');
    onClose();
  }, [path, onClose]);

  if (!open) return null;
  const activeTab = TABS.find((t) => t.path === path)?.id ?? (open === 'voice' ? 'chat' : open);
  const isChat = activeTab === 'chat';

  return createPortal(
    <div
      className="mwin-ov"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mwin" role="dialog" aria-modal="true" aria-label="Janela do Machina" ref={dialogRef} tabIndex={-1}>
        <div className="mwin-h">
          <h2>MACHINA //</h2>
          <div className="mwin-tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="mwin-tab"
                aria-selected={activeTab === t.id}
                onClick={() => {
                  setVisit((n) => n + 1);
                  onSelect(t.id);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button type="button" className="mwin-x" onClick={onClose} aria-label="Fechar (Esc)" title="Fechar (Esc)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </button>
        </div>
        {isChat && <MiniWave />}
        <div className="mwin-body">
          <WindowContent key={`${open}-${visit}`} open={open} onPath={setPath} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default WindowHost;
