import { useEffect } from 'react';
import { ChatPage } from '../pages/ChatPage';
import { SettingsPage } from '../pages/SettingsPage';
import { AgentsPage } from '../pages/AgentsPage';
import { LogsPage } from '../pages/LogsPage';
import { DataSourcesPage } from '../pages/DataSourcesPage';
import { AutoRepairPage } from '../pages/AutoRepairPage';
import { InternalAppsPage } from '../pages/InternalAppsPage';
import { useAppStore } from '../lib/store';

// HUD window keys. 'chat-voice' is the chat window with voice pre-armed.
const WINDOW_TITLES: Record<string, string> = {
  chat: 'CHAT',
  'chat-voice': 'VOICE CHAT',
  settings: 'SETTINGS',
  agents: 'AGENTS',
  logs: 'LOGS',
  data: 'DATA SOURCES',
  repair: 'AUTO-REPAIR',
  apps: 'INTERNAL APPS',
  news: 'GLOBAL NEWS TELEMETRY',
  market: 'GLOBAL FINANCIAL MARKETS',
  calendar: 'CALENDAR // IMPORTANT EVENTS',
};

// ponytail: in-page HUD panels; drag/resize is a later step. DEMO data where
// no live feed exists yet (news/market/calendar).
function windowContent(key: string) {
  switch (key) {
    case 'chat':
      return <ChatPage />;
    case 'chat-voice':
      return <ChatPage voiceMode />;
    case 'settings':
      return <SettingsPage />;
    case 'agents':
      return <AgentsPage />;
    case 'logs':
      return <LogsPage />;
    case 'data':
      return <DataSourcesPage />;
    case 'repair':
      return <AutoRepairPage />;
    case 'apps':
      return <InternalAppsPage />;
    case 'news':
      return (
        <section className="hud-window-demo">
          <strong>BREAKING</strong> LOCAL AI MODEL — GLOBAL EVENTS // LIVE
          <strong>TECH SUMMIT</strong> ONLINE — NEURAL NETWORKS
        </section>
      );
    case 'market':
      return (
        <section className="hud-window-demo">
          NASDAQ +0.82% · S&amp;P 500 +0.47% · BTC/USD +2.14% · EUR/USD -0.12%
        </section>
      );
    case 'calendar':
      return (
        <section className="hud-window-demo">
          14:30 PROJECT REVIEW · 18:00 SECURITY SYNC · 20:15 LOCAL MODEL UPDATE
        </section>
      );
    default:
      return null;
  }
}

export function WindowHost() {
  const openWindows = useAppStore((s) => s.openWindows);
  const closeWindow = useAppStore((s) => s.closeWindow);

  // Esc closes the most recent HUD window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openWindows.length > 0) {
        closeWindow(openWindows[openWindows.length - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openWindows, closeWindow]);

  if (openWindows.length === 0) return null;

  return (
    <div className="hud-window-host" role="dialog" aria-label="Machina HUD windows">
      {openWindows.map((key, index) => (
        <section
          key={key}
          className="hud-window"
          style={{
            left: `${48 + index * 24}px`,
            top: `${56 + index * 24}px`,
            zIndex: 40 + index,
          }}
        >
          <header className="hud-window-header">
            <span className="hud-window-title">{WINDOW_TITLES[key] ?? key.toUpperCase()}</span>
            <button
              className="hud-window-close"
              onClick={() => closeWindow(key)}
              aria-label={`Fechar ${WINDOW_TITLES[key] ?? key}`}
            >
              ×
            </button>
          </header>
          <div className="hud-window-body">{windowContent(key)}</div>
        </section>
      ))}
    </div>
  );
}
