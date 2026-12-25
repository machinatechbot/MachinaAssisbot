import { MachinaHud, type HudAction } from './hud/MachinaHud';

export interface MachinaDashboardTelemetry {
  totalRequests?: number;
  totalTokens?: number;
  avgPowerW?: number;
  totalEnergyJ?: number;
  energyPerTokenJ?: number;
  hw?: {
    cpuPct: number;
    ramUsedGb: number;
    ramTotalGb: number;
    gpu?: { utilPct: number; memUsedGb: number; memTotalGb: number; tempC: number | null };
    disks?: { label: string; usedGb: number; totalGb: number }[];
    procs?: { name: string; pct: number }[];
  };
}

export type MachinaDashboardAction = HudAction | 'agents' | 'data' | 'logs';

interface MachinaDashboardProps {
  telemetry?: MachinaDashboardTelemetry;
  /** Microfone aberto / assistente de voz escutando. */
  listening?: boolean;
  connected?: boolean;
  onAction?: (action: MachinaDashboardAction) => void;
}

/** Visão principal do Machina (HUD M.A.C.H.I.N.A.). */
export function MachinaDashboard({ telemetry, listening, connected, onAction }: MachinaDashboardProps) {
  return (
    <MachinaHud
      telemetry={{ totalTokens: telemetry?.totalTokens, totalRequests: telemetry?.totalRequests, hw: telemetry?.hw }}
      listening={listening}
      connected={connected}
      onAction={onAction}
    />
  );
}

export default MachinaDashboard;
