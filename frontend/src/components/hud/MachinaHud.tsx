import { useEffect, useRef } from 'react';
import './hudFonts.css';
import './hud.css';
import { HUD_MARKUP } from './hudMarkup';
import { startHud, type HudAction, type HudHandle, type HudTelemetry } from './hudEngine';
import { getTtsLevel } from '../../lib/ttsLevel';
import { getServerSpeechLevel } from '../../lib/serverSpeech';
import type { AvatarState } from '../../lib/api';
import { useTtsStore } from '../../lib/tts';
import { useAppStore } from '../../lib/store';

export type { HudAction } from './hudEngine';

interface MachinaHudProps {
  telemetry?: HudTelemetry;
  /** Estado do modo ao vivo, vindo do servidor. */
  voice?: AvatarState;
  /** Servidor do Machina alcançável. */
  connected?: boolean;
  onAction?: (action: HudAction) => void;
}

/**
 * Dashboard HUD da Machina. A marcação é estática (HUD_MARKUP) e o motor
 * (hudEngine) desenha canvas e telemetria; o avatar 3D central é o do projeto.
 */
export function MachinaHud({ telemetry, voice, connected = false, onAction }: MachinaHudProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HudHandle | null>(null);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const ttsSpeaking = useTtsStore((s) => s.state === 'speaking');
  const thinking = useAppStore((s) => s.streamState.isStreaming);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.innerHTML = HUD_MARKUP;
    const handle = startHud(root, {
      onAction: (a) => onActionRef.current?.(a),
      getLevel: () => getTtsLevel() ?? getServerSpeechLevel(),
    });
    handleRef.current = handle;
    return () => {
      handle.dispose();
      handleRef.current = null;
      root.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    const live = Boolean(voice?.live);
    const muted = Boolean(voice?.muted);
    handleRef.current?.setState({
      speaking: ttsSpeaking || Boolean(voice?.speech),
      listening: Boolean(voice?.listening) && !muted,
      thinking: thinking || Boolean(voice?.active && !voice.speech),
      memorizing: Boolean(voice?.memorizing),
      connected,
      live,
      muted,
      voiceError: voice?.voice_error ?? '',
    });
  }, [ttsSpeaking, thinking, voice, connected]);

  useEffect(() => {
    handleRef.current?.setTelemetry(telemetry ?? {});
  }, [telemetry]);

  return <div ref={rootRef} className="mhud" />;
}

export default MachinaHud;
