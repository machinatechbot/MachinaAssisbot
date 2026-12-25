import { useCallback, useEffect, useState } from 'react';
import {
  MachinaDashboard,
  type MachinaDashboardAction,
  type MachinaDashboardTelemetry,
} from '../components/MachinaDashboard';
import { WindowHost, type HudWindowId } from '../components/hud/WindowHost';
import { checkHealth, fetchEnergy, fetchSystemTelemetry, fetchTelemetry, getBase } from '../lib/api';
import { useAppStore } from '../lib/store';

interface EnergyData {
  total_energy_j?: number;
  energy_per_token_j?: number;
  avg_power_w?: number;
}

interface TelemetryStats {
  total_requests?: number;
  total_tokens?: number;
}

/** Estado do assistente de voz (wake word / modo ao vivo), vindo do servidor. */
function useAvatarListening(): boolean {
  const [listening, setListening] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const r = await fetch(`${getBase()}/v1/avatar/state`);
        if (!r.ok) return;
        const data = (await r.json()) as { listening?: boolean };
        if (!cancelled) setListening(Boolean(data.listening));
      } catch {
        // servidor indisponível: mantém o último estado, sem zerar o modo ao vivo
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  return listening;
}

export function DashboardPage() {
  const savings = useAppStore((state) => state.savings);
  const [telemetry, setTelemetry] = useState<MachinaDashboardTelemetry>();
  const [connected, setConnected] = useState(false);
  const [openWindow, setOpenWindow] = useState<HudWindowId | null>(null);
  const listening = useAvatarListening();

  const refresh = useCallback(async () => {
    const [energyResult, statsResult, sysResult, reachable] = await Promise.all([
      fetchEnergy().then((v) => ({ ok: true as const, v })).catch(() => ({ ok: false as const, v: null })),
      fetchTelemetry().then((v) => ({ ok: true as const, v })).catch(() => ({ ok: false as const, v: null })),
      fetchSystemTelemetry().then((v) => ({ ok: true as const, v })).catch(() => ({ ok: false as const, v: null })),
      checkHealth().catch(() => false),
    ]);
    const energy = energyResult.ok ? (energyResult.v as EnergyData) : null;
    const stats = statsResult.ok ? (statsResult.v as TelemetryStats) : null;
    const sys = sysResult.ok ? sysResult.v : null;
    const gpu0 = sys?.gpus[0];

    setConnected(Boolean(reachable));
    setTelemetry({
      totalRequests: savings?.total_calls ?? stats?.total_requests,
      totalTokens: savings?.total_tokens ?? stats?.total_tokens,
      avgPowerW: energy?.avg_power_w,
      totalEnergyJ: energy?.total_energy_j,
      energyPerTokenJ: energy?.energy_per_token_j,
      hw: sys
        ? {
            cpuPct: sys.cpu_pct,
            ramUsedGb: sys.ram_used_gb,
            ramTotalGb: sys.ram_total_gb,
            gpu: gpu0
              ? { utilPct: gpu0.util_pct, memUsedGb: gpu0.mem_used_gb, memTotalGb: gpu0.mem_total_gb, tempC: gpu0.temp_c }
              : undefined,
            disks: sys.disks.map((d) => ({ label: d.mount, usedGb: d.used_gb, totalGb: d.total_gb })),
            procs: sys.top_processes.map((p) => ({ name: p.name, pct: p.cpu_pct })),
          }
        : undefined,
    });
  }, [savings]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const handleAction = useCallback((action: MachinaDashboardAction) => {
    const windows: Record<MachinaDashboardAction, HudWindowId> = {
      voice: 'voice',
      text: 'chat',
      repair: 'repair',
      apps: 'apps',
      settings: 'settings',
      agents: 'agents',
      data: 'data',
      logs: 'logs',
    };
    setOpenWindow(windows[action]);
  }, []);

  return (
    <div style={{ height: '100%', width: '100%' }}>
      <MachinaDashboard
        telemetry={telemetry}
        listening={listening}
        connected={connected}
        onAction={handleAction}
      />
      <WindowHost
        open={openWindow}
        onSelect={setOpenWindow}
        onClose={() => setOpenWindow(null)}
      />
    </div>
  );
}
