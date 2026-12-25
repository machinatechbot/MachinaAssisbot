import { useCallback, useEffect, useState } from 'react';
import {
  MachinaDashboard,
  type MachinaDashboardAction,
  type MachinaDashboardTelemetry,
} from '../components/MachinaDashboard';
import { WindowHost, type HudWindowId } from '../components/hud/WindowHost';
import { checkHealth, fetchEnergy, fetchTelemetry, getBase } from '../lib/api';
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

export function DashboardPage() {
  const savings = useAppStore((state) => state.savings);
  const openWindow = useAppStore((state) => state.openWindow);
  const [telemetry, setTelemetry] = useState<MachinaDashboardTelemetry>();
  const [connected, setConnected] = useState(false);
  const [openWindow, setOpenWindow] = useState<HudWindowId | null>(null);
  const listening = useAvatarListening();

  const refresh = useCallback(async () => {
    const [energyResult, statsResult, reachable] = await Promise.all([
      fetchEnergy().then((v) => ({ ok: true as const, v })).catch(() => ({ ok: false as const, v: null })),
      fetchTelemetry().then((v) => ({ ok: true as const, v })).catch(() => ({ ok: false as const, v: null })),
      checkHealth().catch(() => false),
    ]);
    const energy = energyResult.ok ? (energyResult.v as EnergyData) : null;
    const stats = statsResult.ok ? (statsResult.v as TelemetryStats) : null;

    setConnected(Boolean(reachable));
    setTelemetry({
      totalRequests: savings?.total_calls ?? stats?.total_requests,
      totalTokens: savings?.total_tokens ?? stats?.total_tokens,
      avgPowerW: energy?.avg_power_w,
      totalEnergyJ: energy?.total_energy_j,
      energyPerTokenJ: energy?.energy_per_token_j,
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
        open={openWindow as HudWindowId | null}
        onSelect={(id: HudWindowId) => setOpenWindow(id)}
        onClose={() => setOpenWindow(null)}
      />
    </div>
  );
}