import { useEffect, useRef } from 'react';
import './hudFonts.css';
import './hud.css';
import { HUD_MARKUP } from './hudMarkup';
import { startHud, type HudAction, type HudHandle, type HudTelemetry } from './hudEngine';
import { getTtsLevel } from '../../lib/ttsLevel';
import { useTtsStore } from '../../lib/tts';
import { useAppStore } from '../../lib/store';

export type { HudAction } from './hudEngine';

interface MachinaHudProps {
  telemetry?: HudTelemetry;
  /** Escuta de voz ligada (microfone aberto). */
  listening?: boolean;
  /** Servidor do Machina alcançável. */
  connected?: boolean;
  onAction?: (action: HudAction) => void;
}

/**
 * Dashboard HUD da Machina. A marcação é estática (HUD_MARKUP) e o motor
 * (hudEngine) desenha canvas e telemetria; o avatar 3D central é o do projeto.
 */
export function MachinaHud({ telemetry, listening = false, connected = false, onAction }: MachinaHudProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HudHandle | null>(null);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const speaking = useTtsStore((s) => s.state === 'speaking');
  const thinking = useAppStore((s) => s.streamState.isStreaming);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.innerHTML = HUD_MARKUP;
    const handle = startHud(root, {
      onAction: (a) => onActionRef.current?.(a),
      getLevel: getTtsLevel,
    });
    handleRef.current = handle;
    return () => {
      handle.dispose();
      handleRef.current = null;
      root.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    handleRef.current?.setState({ speaking, thinking, listening, connected });
  }, [speaking, thinking, listening, connected]);

  const tokens = telemetry?.totalTokens;
  const requests = telemetry?.totalRequests;
  useEffect(() => {
    handleRef.current?.setTelemetry({ totalTokens: tokens, totalRequests: requests });
  }, [tokens, requests]);

  return <div ref={rootRef} className="mhud" />;
}

export default MachinaHud;
