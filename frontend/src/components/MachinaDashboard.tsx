import { MachinaHud, type HudAction } from './hud/MachinaHud';

export interface MachinaDashboardTelemetry {
  totalRequests?: number;
  totalTokens?: number;
  avgPowerW?: number;
  totalEnergyJ?: number;
  energyPerTokenJ?: number;
  // Live system telemetry (psutil endpoint). undefined -> DEMO fallback no HUD.
  cpuPct?: number;
  cpuTempC?: number;
  ramUsedGb?: number;
  ramTotalGb?: number;
  vramUsedGb?: number;
  vramTotalGb?: number;
  gpuTempC?: number;
  processes?: number;
}

export type MachinaDashboardAction = HudAction | 'agents' | 'data' | 'logs';

interface MachinaDashboardProps {
  telemetry?: MachinaDashboardTelemetry;
  /** Microfone aberto / assistente de voz escutando. */
  listening?: boolean;
  /** Servidor do Machina alcançável. */
  connected?: boolean;
  onAction?: (action: MachinaDashboardAction) => void;
}

/** Visão principal do Machina (HUD M.A.C.H.I.N.A.). */
export function MachinaDashboard({ telemetry, listening, connected, onAction }: MachinaDashboardProps) {
  return (
    <MachinaHud
      telemetry={telemetry}
      listening={listening}
      connected={connected}
      onAction={onAction}
    />
  );
}

export default MachinaDashboard;
