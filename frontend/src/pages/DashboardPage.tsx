import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { MachinaHud, type HudAction } from '../components/hud/MachinaHud';
import type { HudTelemetry } from '../components/hud/hudEngine';
import { WindowHost, type HudWindowId } from '../components/hud/WindowHost';
import {
  checkHealth,
  fetchAvatarState,
  fetchSystemTelemetry,
  setAvatarFlag,
  setLiveMode,
  type AvatarState,
} from '../lib/api';
import { useAppStore } from '../lib/store';

/** Estado do modo ao vivo (avatar flutuante e microfone), vindo do servidor. */
function useAvatarState() {
  const [state, setState] = useState<AvatarState>();
  useEffect(() => {
    let cancelled = false;
    const poll = () =>
      fetchAvatarState()
        .then((next) => !cancelled && setState(next))
        .catch(() => {}); // servidor indisponível: mantém o último estado
    void poll();
    const timer = window.setInterval(() => void poll(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  return [state, setState] as const;
}

export function DashboardPage() {
  const savings = useAppStore((state) => state.savings);
  const conversations = useAppStore((state) => state.conversations);
  const [hw, setHw] = useState<HudTelemetry['hw']>();
  const [connected, setConnected] = useState(false);
  const [openWindow, setOpenWindow] = useState<HudWindowId | null>(null);
  const [voice, setVoice] = useAvatarState();

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const [sys, reachable] = await Promise.all([
        fetchSystemTelemetry().catch(() => null),
        checkHealth().catch(() => false),
      ]);
      if (cancelled) return;
      const gpu = sys?.gpus[0];
      setConnected(Boolean(reachable));
      setHw(
        sys
          ? {
              cpuPct: sys.cpu_pct,
              cpuTempC: sys.cpu_temp_c,
              threads: sys.threads,
              ramUsedGb: sys.ram_used_gb,
              ramTotalGb: sys.ram_total_gb,
              gpu: gpu && {
                utilPct: gpu.util_pct,
                memUsedGb: gpu.mem_used_gb,
                memTotalGb: gpu.mem_total_gb,
                tempC: gpu.temp_c,
              },
              disks: sys.disks.map((d) => ({ label: d.mount, usedGb: d.used_gb, totalGb: d.total_gb })),
              procs: sys.top_processes.map((p) => ({ name: p.name, pct: p.cpu_pct })),
            }
          : undefined,
      );
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const replies = useMemo(
    () =>
      conversations
        .flatMap((c) => c.messages)
        .filter((m) => m.role === 'assistant' && m.telemetry)
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-44)
        .map(({ telemetry: t }) => ({
          tokensPerSec: t?.tokens_per_sec,
          ttftMs: t?.ttft_ms,
          totalMs: t?.total_ms,
          complexity: t?.complexity_score,
        })),
    [conversations],
  );

  const telemetry = useMemo<HudTelemetry>(
    () => ({
      totalRequests: savings?.total_calls,
      totalTokens: savings?.total_tokens,
      inputTokens: savings?.total_prompt_tokens,
      outputTokens: savings?.total_completion_tokens,
      replies,
      hw,
    }),
    [savings, replies, hw],
  );

  const handleAction = async (action: HudAction) => {
    if (action === 'live' || action === 'mute') {
      try {
        if (action === 'live') await setLiveMode(!voice?.live);
        else await setAvatarFlag('muted', !voice?.muted);
        setVoice(await fetchAvatarState());
      } catch (error) {
        toast.error(`Não consegui mudar o modo ao vivo: ${error instanceof Error ? error.message : error}`);
      }
      return;
    }
    setOpenWindow(action === 'text' ? 'chat' : action);
  };

  const closeWindow = useCallback(() => setOpenWindow(null), []);

  return (
    <div style={{ height: '100%', width: '100%' }}>
      <MachinaHud telemetry={telemetry} voice={voice} connected={connected} onAction={handleAction} />
      <WindowHost open={openWindow} onSelect={setOpenWindow} onClose={closeWindow} />
    </div>
  );
}
