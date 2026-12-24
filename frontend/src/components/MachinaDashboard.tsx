import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  Activity,
  Bot,
  CalendarDays,
  Cpu,
  Database,
  Gauge,
  Grid2X2,
  HardDrive,
  History,
  Mic,
  MessageSquare,
  Radio,
  Settings,
  Wrench,
  Zap,
} from 'lucide-react';
import { MachinaAvatar } from './MachinaAvatar';
import {
  getTtsAudioLevel,
  getTtsWaveformBars,
} from '../lib/tts-audio-graph';
import './MachinaDashboard.css';

export interface MachinaDashboardTelemetry {
  totalRequests?: number;
  totalTokens?: number;
  avgPowerW?: number;
  totalEnergyJ?: number;
  energyPerTokenJ?: number;
  // Live system telemetry (psutil endpoint). undefined -> DEMO fallback.
  cpuPct?: number;
  cpuTempC?: number;
  ramUsedGb?: number;
  ramTotalGb?: number;
  vramUsedGb?: number;
  vramTotalGb?: number;
  gpuTempC?: number;
  processes?: number;
}

export type MachinaDashboardAction =
  | 'voice'
  | 'text'
  | 'repair'
  | 'apps'
  | 'settings'
  | 'agents'
  | 'data'
  | 'logs';

interface MachinaDashboardProps {
  telemetry?: MachinaDashboardTelemetry;
  active?: boolean;
  listening?: boolean;
  onAction?: (action: MachinaDashboardAction) => void;
}

const CPU_BARS = [22, 38, 26, 42, 31, 55, 45, 48, 39, 61, 54, 73, 59, 48, 62, 52];
const TOKEN_BARS = [18, 26, 22, 39, 31, 48, 42, 57, 52, 69, 61, 76, 72, 83, 79, 92];
const WAVE_BARS = [8, 12, 18, 27, 19, 34, 29, 48, 37, 52, 43, 65, 58, 72, 54, 81, 70, 48, 59, 40, 32, 24, 16, 10];

function formatNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

function MiniBars({ values, label }: { values: number[]; label: string }) {
  return (
    <div className="machina-mini-bars" aria-label={label}>
      {values.map((value, index) => (
        <span
          key={`${label}-${index}`}
          style={{ height: `${value}%` }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

function Panel({
  title,
  children,
  className = '',
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`machina-panel ${className}`}>
      <header className="machina-panel-title">
        <span>{title}</span>
        <i aria-hidden="true" />
      </header>
      {children}
    </section>
  );
}

export function MachinaDashboard({
  telemetry,
  active: activeProp,
  listening: listeningProp,
  onAction,
}: MachinaDashboardProps) {
  const [now, setNow] = useState(() => new Date());
  const [internalActive, setInternalActive] = useState(false);
  const [internalListening, setInternalListening] = useState(false);
  const [openTabModal, setOpenTabModal] = useState<string | null>(null);
  const [liveWave, setLiveWave] = useState<number[] | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const rafRef = useRef(0);
  const active = activeProp ?? internalActive;
  const listening = listeningProp ?? internalListening;

  const closeTabModal = useCallback(() => setOpenTabModal(null), []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Real-time waveform + core pulse driven by the TTS AnalyserNode.
  // State only updates when a value actually changes (frame-level re-render
  // of the whole HUD is avoided); static DEMO bars stay while no graph exists.
  useEffect(() => {
    let running = true;
    let lastWave: number[] | null = null;
    let lastLevel = -1;
    const tick = () => {
      if (!running) return;
      const wave = getTtsWaveformBars(WAVE_BARS.length);
      const quantLevel = Math.round(getTtsAudioLevel() * 20) / 20;
      const waveChanged =
        wave !== lastWave &&
        !(wave && lastWave && lastWave.length === wave.length &&
          wave.every((v, i) => v === lastWave![i]));
      if (waveChanged) {
        lastWave = wave;
        setLiveWave(wave);
      }
      if (quantLevel !== lastLevel) {
        lastLevel = quantLevel;
        setAudioLevel(quantLevel);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      running = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const live = useMemo(() => ({
    requests: telemetry?.totalRequests ?? 1284,
    tokens: telemetry?.totalTokens ?? 842_930,
    power: telemetry?.avgPowerW ?? 42.8,
    energy: telemetry?.totalEnergyJ ?? 18_420,
    energyPerToken: telemetry?.energyPerTokenJ ?? 0.019,
    cpu: telemetry?.cpuPct,
    cpuTemp: telemetry?.cpuTempC,
    gpuTemp: telemetry?.gpuTempC,
    ramUsed: telemetry?.ramUsedGb,
    ramTotal: telemetry?.ramTotalGb,
    vramUsed: telemetry?.vramUsedGb,
    vramTotal: telemetry?.vramTotalGb,
    processes: telemetry?.processes,
  }), [telemetry]);

  const handleAction = (action: MachinaDashboardAction) => {
    if (action === 'voice') {
      setInternalListening((value) => !value);
      setInternalActive(false);
    }
    if (action === 'text') setInternalActive((value) => !value);
    onAction?.(action);
  };

  const time = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const date = now.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });

  return (
    <main className="machina-dashboard" style={{ height: '100%', width: '100%' }}>
      <div className="machina-dashboard-grid" aria-hidden="true" />
      <div className="machina-dashboard-shell">
        <header className="machina-topbar">
          <div className="machina-status">
            <span className="machina-live-dot" />
            STATUS: OPTIMAL // 100% ONLINE
          </div>
          <div className="machina-clock">{time} <span>{date}</span></div>
          <div className="machina-brand">
            <strong>M.A.C.H.I.N.A.</strong>
            <span>AI COGNITIVE ENGINE // PC SYSTEM OVERVIEW</span>
          </div>
          <div className="machina-encryption">ENCRYPTION CODE: 09X43X25</div>
          <div className="machina-clearance">LEVEL 5 CLEARANCE</div>
        </header>

        <div className="machina-layout">
          <aside className="machina-left-column">
            <Panel title="PC HARDWARE // SYSTEM TELEMETRY">
              <div className="machina-hardware-grid">
                <div>
                  <strong>RAM</strong>
                  <span>
                    {live.ramUsed !== undefined && live.ramTotal !== undefined
                      ? `${live.ramUsed.toFixed(1)} GB / ${live.ramTotal.toFixed(0)} GB`
                      : '18.4 GB / 64 GB'}
                    {live.ramUsed === undefined && <i className="machina-demo-badge">DEMO</i>}
                  </span>
                  <MiniBars
                    values={live.ramUsed !== undefined && live.ramTotal !== undefined
                      ? Array.from({ length: 8 }, (_, i) => Math.min(100, (live.ramUsed! / live.ramTotal!) * 100 + i * 4))
                      : [18, 24, 31, 39, 43, 48, 55, 61]}
                    label="RAM usage"
                  />
                </div>
                <div>
                  <strong>VRAM</strong>
                  <span>
                    {live.vramUsed !== undefined && live.vramTotal !== undefined
                      ? `${live.vramUsed.toFixed(1)} GB / ${live.vramTotal.toFixed(0)} GB`
                      : '12.8 GB / 24 GB'}
                    {live.vramUsed === undefined && <i className="machina-demo-badge">DEMO</i>}
                  </span>
                  <MiniBars
                    values={live.vramUsed !== undefined && live.vramTotal !== undefined
                      ? Array.from({ length: 8 }, (_, i) => Math.min(100, (live.vramUsed! / live.vramTotal!) * 100 + i * 4))
                      : [26, 31, 38, 44, 49, 57, 64, 71]}
                    label="VRAM usage"
                  />
                </div>
                <div>
                  <strong>CPU / TEMPERATURE</strong>
                  <span>
                    {live.cpu !== undefined
                      ? `${live.cpu.toFixed(1)} %`
                      : live.cpuTemp !== undefined
                      ? `${live.cpuTemp.toFixed(0)} C`
                      : '42 C'}
                    {live.gpuTemp !== undefined && (
                      <span> // GPU {live.gpuTemp.toFixed(0)} C</span>
                    )}
                    {live.cpu === undefined && live.cpuTemp === undefined && (
                      <i className="machina-demo-badge">DEMO</i>
                    )}
                  </span>
                  <MiniBars
                    values={live.cpu !== undefined
                      ? Array.from({ length: 16 }, (_, i) => Math.max(4, live.cpu! - i * 2))
                      : CPU_BARS}
                    label="CPU load"
                  />
                </div>
                <div>
                  <strong>PROCESSES</strong>
                  <span>
                    {live.processes !== undefined
                      ? `${live.processes} ACTIVE`
                      : '214 ACTIVE // 6.2 GB'}
                    {live.processes === undefined && <i className="machina-demo-badge">DEMO</i>}
                  </span>
                  <MiniBars values={TOKEN_BARS} label="Process activity" />
                </div>
              </div>
            </Panel>

            <Panel title="ACTIVE PROCESSES // NEURAL FRAME">
              <div className="machina-processes">
                <div className="machina-neural-frame">
                  <Bot aria-hidden="true" />
                  <span>NEURAL<br />FRAME</span>
                </div>
                <div className="machina-process-list">
                  {[
                    ['machina_core', 'ACTIVE'],
                    ['voice_stream', 'ACTIVE'],
                    ['memory_index', 'SYNC'],
                    ['agent_router', 'ACTIVE'],
                  ].map(([name, state]) => (
                    <div key={name}>
                      <span>{name}</span>
                      <b>{state}</b>
                    </div>
                  ))}
                </div>
              </div>
              <div className="machina-synaptic-load">
                <span>CPU SYNAPTIC LOAD</span>
                <div><i style={{ width: '68%' }} />68%</div>
                <div><i style={{ width: '52%' }} />52%</div>
                <div><i style={{ width: '41%' }} />41%</div>
              </div>
            </Panel>
          </aside>

          <section className="machina-core">
            <div className="machina-core-radar" aria-hidden="true" style={{
              boxShadow: `0 0 ${20 + audioLevel * 60}px rgba(81, 197, 253, ${0.08 + audioLevel * 0.5}), 0 0 ${45 + audioLevel * 100}px rgba(142, 109, 252, ${0.05 + audioLevel * 0.4})`,
            }}>
              <span /><span /><span /><span />
            </div>
            <div className="machina-core-label machina-core-label-left">
              <strong>NEURAL CORE<br />INTEGRATION</strong>
              <span>{live.energyPerToken.toFixed(3)} J / TOKEN</span>
            </div>
            <div className="machina-core-label machina-core-label-right">
              <strong>ROTATIONAL<br />ANALYTICS</strong>
              <span>{live.requests.toLocaleString()} REQUESTS</span>
            </div>
            <div className="machina-avatar-stage">
              <MachinaAvatar
                active={active}
                listening={listening}
                showNeuralBrain
              />
            </div>
            <div className="machina-core-readout">
              <span>CORE // {active ? 'THINKING' : listening ? 'LISTENING' : 'STABLE'}</span>
              <strong>{formatNumber(live.tokens)}</strong>
              <small>TOKENS PROCESSED</small>
            </div>
          </section>

          <aside className="machina-right-column">
            <Panel title="GLOBAL NEWS TELEMETRY // WORLD MATRIX" className="machina-news-panel">
              <div className="machina-news-grid">
                <div>
                  <strong>BREAKING</strong>
                  <span>LOCAL AI MODEL</span>
                  <small>GLOBAL EVENTS // LIVE</small>
                </div>
                <div>
                  <strong>TECH SUMMIT</strong>
                  <span>ONLINE</span>
                  <small>NEURAL NETWORKS</small>
                </div>
              </div>
              <div className="machina-world-map">
                <span className="machina-world-orbit orbit-one" />
                <span className="machina-world-orbit orbit-two" />
                <GlobeGlyph />
              </div>
            </Panel>

            <Panel title="GLOBAL FINANCIAL MARKETS // STOCK EXCHANGE">
              <div className="machina-market-grid">
                <div><span>NASDAQ</span><strong>+0.82%</strong></div>
                <div><span>S&amp;P 500</span><strong>+0.47%</strong></div>
                <div><span>BTC / USD</span><strong>+2.14%</strong></div>
                <div><span>EUR / USD</span><strong>-0.12%</strong></div>
              </div>
              <MiniBars values={[24, 31, 27, 44, 40, 56, 49, 65, 58, 73, 68, 85]} label="Market movement" />
            </Panel>

            <Panel title="CALENDAR // IMPORTANT EVENTS">
              <div className="machina-calendar">
                <div className="machina-calendar-grid">
                  {Array.from({ length: 28 }, (_, index) => (
                    <span key={index} className={index === 17 ? 'selected' : ''}>
                      {index + 1}
                    </span>
                  ))}
                </div>
                <div className="machina-event-list">
                  <span>14:30 // PROJECT REVIEW</span>
                  <span>18:00 // SECURITY SYNC</span>
                  <span>20:15 // LOCAL MODEL UPDATE</span>
                </div>
              </div>
            </Panel>
          </aside>
        </div>

        {/* Bottom row tabs */}
        <div className="machina-bottom-row">
          <div className="machina-tabs">
            <button
              className="machina-tab"
              onClick={() => setOpenTabModal(null)}
            >
              OVERVIEW
            </button>
            <button
              className="machina-tab"
              onClick={() => setOpenTabModal('voice')}
            >
              VOICE
            </button>
            <button
              className="machina-tab"
              onClick={() => setOpenTabModal('features')}
            >
              FEATURES
            </button>
            <button
              className="machina-tab"
              onClick={() => setOpenTabModal('telemetry')}
            >
              TELEMETRY
            </button>
          </div>
        </div>

        {/* Voice modal */}
        {openTabModal === 'voice' && (
          <div className="machina-modal-backdrop" onClick={closeTabModal}>
            <div className="machina-modal" onClick={(e) => e.stopPropagation()}>
              <header className="machina-modal-header">
                <span>VOICE</span>
                <button className="machina-modal-close" onClick={closeTabModal}>
                  <svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 6l8 8M6 18l8-8" /></svg>
                </button>
              </header>
              <div className="machina-modal-body">
                <Panel title="MACHINA VOICE INTERACTION // SPEAKING / LISTENING" className="machina-voice-panel">
                  <div className="machina-waveform">
                    <MiniBars
                      values={liveWave ?? WAVE_BARS}
                      label="Voice waveform"
                    />
                  </div>
                  <span className={`machina-voice-state ${listening ? 'is-listening' : ''}`}>
                    <Radio size={12} /> {listening ? 'LISTENING' : 'READY'}
                  </span>
                </Panel>
              </div>
            </div>
          </div>
        )}

        {/* Features modal */}
        {openTabModal === 'features' && (
          <div className="machina-modal-backdrop" onClick={closeTabModal}>
            <div className="machina-modal" onClick={(e) => e.stopPropagation()}>
              <header className="machina-modal-header">
                <span>FEATURES</span>
                <button className="machina-modal-close" onClick={closeTabModal}>
                  <svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 6l8 8M6 18l8-8" /></svg>
                </button>
              </header>
              <div className="machina-modal-body">
                <Panel title="QUICK ACCESS PROTOCOLS // INTERACTIVE CONTROLS" className="machina-controls-panel">
                  <div className="machina-controls">
                    <button type="button" onClick={() => handleAction('voice')}>
                      <Mic /> <span>VOICE CHAT</span>
                    </button>
                    <button type="button" onClick={() => handleAction('text')}>
                      <MessageSquare /> <span>TEXT CHAT</span>
                    </button>
                    <button type="button" onClick={() => handleAction('repair')}>
                      <Wrench /> <span>AUTO-REPAIR</span>
                    </button>
                    <button type="button" onClick={() => handleAction('apps')}>
                      <Grid2X2 /> <span>INTERNAL APPS</span>
                    </button>
                    <button type="button" onClick={() => handleAction('settings')}>
                      <Settings /> <span>SETTINGS</span>
                    </button>
                    <button type="button" onClick={() => handleAction('agents')}>
                      <Bot /> <span>AGENTS</span>
                    </button>
                    <button type="button" onClick={() => handleAction('data')}>
                      <Database /> <span>DATA</span>
                    </button>
                    <button type="button" onClick={() => handleAction('logs')}>
                      <History /> <span>LOGS</span>
                    </button>
                  </div>
                </Panel>
              </div>
            </div>
          </div>
        )}

        {/* Telemetry modal */}
        {openTabModal === 'telemetry' && (
          <div className="machina-modal-backdrop" onClick={closeTabModal}>
            <div className="machina-modal" onClick={(e) => e.stopPropagation()}>
              <header className="machina-modal-header">
                <span>TELEMETRY</span>
                <button className="machina-modal-close" onClick={closeTabModal}>
                  <svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 6l8 8M6 18l8-8" /></svg>
                </button>
              </header>
              <div className="machina-modal-body">
                <Panel title="MACHINA TELEMETRY FEEDS" className="machina-feed-panel">
                  <div className="machina-feed-list">
                    <span><Activity /> ENGINE {live.power.toFixed(1)} W</span>
                    <span><Cpu /> CPU LOAD {live.cpu !== undefined ? `${live.cpu.toFixed(0)}%` : '68%'}</span>
                    <span><Gauge /> REQUESTS {live.requests.toLocaleString()}</span>
                    <span><HardDrive /> MEMORY {live.ramUsed !== undefined ? `${live.ramUsed.toFixed(1)} GB` : '18.4 GB'}</span>
                    <span><Zap /> ENERGY {(live.energy / 1000).toFixed(1)} kJ</span>
                  </div>
                </Panel>
              </div>
            </div>
          </div>
        )}

        <footer className="machina-footer">
          <CalendarDays size={12} /> MACHINA // OPENJARVIS COMPATIBLE INTERFACE
        </footer>
      </div>
    </main>
  );
}

function GlobeGlyph() {
  return (
    <svg viewBox="0 0 180 180" role="img" aria-label="Global telemetry matrix">
      <circle cx="90" cy="90" r="70" />
      <ellipse cx="90" cy="90" rx="34" ry="70" />
      <ellipse cx="90" cy="90" rx="70" ry="30" />
      <path d="M25 90h130M90 20v140M42 52h96M42 128h96" />
    </svg>
  );
}
