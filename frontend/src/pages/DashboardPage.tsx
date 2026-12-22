import { useCallback, useEffect, useState } from 'react';
import {
  MachinaDashboard,
  type MachinaDashboardAction,
  type MachinaDashboardTelemetry,
} from '../components/MachinaDashboard';
import { fetchEnergy, fetchSystem, fetchTelemetry, type SystemTelemetry } from '../lib/api';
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
    const [energyResult, statsResult, systemResult] = await Promise.allSettled([
      fetchEnergy(),
      fetchTelemetry(),
      fetchSystem(),
    ]);
    const energy = energyResult.status === 'fulfilled'
      ? energyResult.value as EnergyData
      : null;
    const stats = statsResult.status === 'fulfilled'
      ? statsResult.value as TelemetryStats
      : null;
    const system = systemResult.status === 'fulfilled'
      ? systemResult.value as SystemTelemetry
      : null;

    setTelemetry({
      totalRequests: savings?.total_calls ?? stats?.total_requests,
      totalTokens: savings?.total_tokens ?? stats?.total_tokens,
      avgPowerW: energy?.avg_power_w,
      totalEnergyJ: energy?.total_energy_j,
      energyPerTokenJ: energy?.energy_per_token_j,
      cpuPct: system?.cpu_percent,
      cpuTempC: system?.cpu_temp_c ?? undefined,
      ramUsedGb: system?.ram_used_gb,
      ramTotalGb: system?.ram_total_gb,
      vramUsedGb: system?.vram_used_gb ?? undefined,
      vramTotalGb: system?.vram_total_gb ?? undefined,
      gpuTempC: system?.gpu_temp_c ?? undefined,
      processes: system?.processes ?? undefined,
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
