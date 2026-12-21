import { useCallback, useEffect, useState } from 'react';
import {
  MachinaDashboard,
  type MachinaDashboardAction,
  type MachinaDashboardTelemetry,
} from '../components/MachinaDashboard';
import { fetchEnergy, fetchTelemetry } from '../lib/api';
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

  const refresh = useCallback(async () => {
    const [energyResult, statsResult] = await Promise.allSettled([
      fetchEnergy(),
      fetchTelemetry(),
    ]);
    const energy = energyResult.status === 'fulfilled'
      ? energyResult.value as EnergyData
      : null;
    const stats = statsResult.status === 'fulfilled'
      ? statsResult.value as TelemetryStats
      : null;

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

  // Dashboard actions open HUD windows instead of navigating routes.
  const handleAction = useCallback((action: MachinaDashboardAction) => {
    const windows: Record<MachinaDashboardAction, string> = {
      voice: 'chat-voice',
      text: 'chat',
      repair: 'repair',
      apps: 'apps',
      settings: 'settings',
      agents: 'agents',
      data: 'data',
      logs: 'logs',
    };
    openWindow(windows[action]);
  }, [openWindow]);

  return (
    <div style={{ height: '100%', width: '100%' }}>
      <MachinaDashboard
        telemetry={telemetry}
        onAction={handleAction}
      />
    </div>
  );
}
