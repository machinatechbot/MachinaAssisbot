import { useEffect, useMemo, useState, useCallback } from 'react';
import { useAppStore } from '../lib/store';
import { MachinaAvatar } from './MachinaAvatar';
import { getBase } from '../lib/api';
import { useNavigate } from 'react-router';

interface FloatingMachinaAvatarProps {
  /** Tamanho do avatar em px. Padrão: 160. */
  size?: number;
  /** Intervalo de polling do estado, em ms. Padrão: 1500. */
  pollMs?: number;
  /** Se o avatar deve ser arrastável. Padrão: true. */
  draggable?: boolean;
  /** Se o avatar deve ser minimizável. Padrão: true. */
  minimizable?: boolean;
}

/**
 * Avatar 3D flutuante fixo no canto inferior direito.
 * pointer-events: none no wrapper deixa o mouse passar para a interface.
 * O brilho "pensando" segue GET /v1/avatar/state, alimentado pelo assistente de voz.
 * Quando draggable é true, o usuário pode clicar e arrastar o avatar para qualquer lugar da tela.
 * Quando minimizable é true, o avatar pode ser minimizado para a área de notificação/barra e restaurado.
 */
export function FloatingMachinaAvatar({
  size,
  pollMs = 1500,
  draggable = true,
  minimizable = true,
}: FloatingMachinaAvatarProps) {
  const voiceOutputEnabled = useAppStore((s) => s.settings.voiceOutputEnabled);
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState({ x: 16, y: 16 });
  const [isListening, setIsListening] = useState(false);
  const [pollFailCount, setPollFailCount] = useState(0);
  const [minimized, setMinimized] = useState(false);

  const MAX_POLL_FAILURES = 3;

  // Tamanho responsivo: 12% da altura do viewport, max 180px largura
  const resolvedSize = useMemo(() => {
    if (typeof window === 'undefined') return 160;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    // Tamanho baseado na altura da viewport: 1/8 da altura = ~12.5%
    // Mantém 16:9, máximo 200px de altura, mínimo 120px
    const maxHeight = Math.min(Math.round(vh / 8), 200);
    // Largura correspondente em 16:9
    const width = Math.round(maxHeight * 16 / 9);
    // Garantir que não exceda 25% da largura da tela e não seja menor que 120
    const maxAllowedWidth = Math.round(vw * 0.25);
    const finalSize = Math.max(120, Math.min(width, maxAllowedWidth));
    // Altura final consistente com a largura escolhida
    return Math.round(finalSize * 9 / 16);
  }, []);

  // Polling do estado do avatar - sincronizado com voiceOutputEnabled
  useEffect(() => {
    if (!voiceOutputEnabled) {
      setActive(false);
      setIsListening(false);
      setPollFailCount(0);
      setMinimized(false);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        try {
          const res = await fetch('/v1/avatar/state', { signal: controller.signal });
          if (!res.ok) {
            if (!cancelled) {
              setPollFailCount((prev) => {
                const next = prev + 1;
                if (next >= MAX_POLL_FAILURES) {
                  setIsListening(false);
                  setActive(false);
                  setMinimized(false);
                }
                return next;
              });
            }
            return;
          }
          const data = await res.json();
          if (!cancelled) {
            setPollFailCount(0);
            setActive(Boolean(data?.active));
            setIsListening(Boolean(data?.listening));
            // Se estiver minimizado e voltar a ouvir, desminimiza
            if (minimized && !isListening) setMinimized(false);
          }
        } finally {
          clearTimeout(timeout);
        }
      } catch {
        // servidor fora do ar: incrementa contador de falhas
        if (!cancelled) {
          setPollFailCount((prev) => {
            const next = prev + 1;
            if (next >= MAX_POLL_FAILURES) {
              setIsListening(false);
              setActive(false);
              setMinimized(false);
            }
            return next;
          });
        }
      }
    };
    tick();
    const id = setInterval(tick, pollMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [pollMs, voiceOutputEnabled, minimized]);

  // Click handler for "follow to speak" mode
  const navigate = useNavigate();
  const handleAvatarClick = useCallback(async () => {
    if (!voiceOutputEnabled) return;

    // Navigate to dashboard on click
    navigate('/');

    try {
      const apiUrl = getBase();
      const response = await fetch(`${apiUrl}/v1/avatar/listening`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !isListening }),
      });
      if (response.ok) {
        setIsListening(!isListening);
        // Se estava minimizado e clicou, desminimiza
        if (minimized) setMinimized(false);
      }
    } catch (error) {
      console.warn('[Machina] Falha ao alternar modo escuta:', error);
    }
  }, [isListening, voiceOutputEnabled, minimized, navigate]);

  // Arrastabilidade
  useEffect(() => {
    if (!draggable || !voiceOutputEnabled) return;

    let isDragging = false;
    let offsetX = 0;
    let offsetY = 0;
    let startX = 0;
    let startY = 0;

    const container = document.getElementById('floating-machina-avatar');
    if (!container) return;

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'BUTTON' || target?.tagName === 'SELECT') return;
      if (!minimized) {
        isDragging = true;
        startX = e.clientX - position.x;
        startY = e.clientY - position.y;
        offsetX = e.clientX;
        offsetY = e.clientY;
        container.style.transition = 'none';
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      e.preventDefault();
      const newX = e.clientX - startX;
      const newY = e.clientY - startY;
      // Limites simples: não sair da viewport
      const maxX = window.innerWidth - resolvedSize;
      const maxY = window.innerHeight - Math.round(resolvedSize * 16 / 9);
      const clampedX = Math.max(0, Math.min(newX, maxX));
      const clampedY = Math.max(0, Math.min(newY, maxY));
      setPosition({ x: clampedX, y: clampedY });
    };

    const onMouseUp = () => {
      isDragging = false;
      container.style.transition = '';
    };

    container.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);

    return () => {
      container.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [draggable, position, size, voiceOutputEnabled, minimized]);

  // Minimizar: botão "–" reduz opacidade e libera o canvas; restaura com "▲".
  // O estado real do overlay Tauri (janela separada na desktop) é gerenciado
  // em lib.rs via WindowEvent::Minimized/Restored.

  const style = useMemo(
    () => ({
      width: resolvedSize,
      height: Math.round(resolvedSize * 16 / 9),
      position: 'fixed' as const,
      right: position.x,
      bottom: minimized ? 'auto' : position.y,
      pointerEvents: minimized ? 'none' : (voiceOutputEnabled ? 'auto' : 'none') as 'auto' | 'none',
      zIndex: minimized ? 9998 : 9999,
      left: 'auto',
      top: 'auto',
      display: voiceOutputEnabled ? 'block' : 'none',
      cursor: voiceOutputEnabled ? 'pointer' : 'default',
      // Sinal visual de minimized
      opacity: minimized ? 0.7 : 1.0,
      transition: 'opacity 200ms',
    }),
    [size, position, voiceOutputEnabled, minimized],
  );

  // Botão de minimizar/maximizar quando o avatar não está sendo arrastado
  const minimizeBtn = minimized ? (
    <button
      onClick={() => setMinimized(false)}
      style={{
        position: 'absolute',
        left: 4,
        top: 4,
        width: 20,
        height: 20,
        borderRadius: '50%',
        background: 'rgba(81,197,253,0.3)',
        border: '1px solid rgba(81,197,253,0.5)',
        color: '#51c5fd',
        fontSize: 12,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
        transition: 'background 0.2s',
      }}
      title="Restaurar"
    >
      ▲
    </button>
  ) : (
    <button
      onClick={() => setMinimized(true)}
      style={{
        position: 'absolute',
        right: 4,
        top: 4,
        width: 20,
        height: 20,
        borderRadius: '4px',
        background: 'rgba(81,197,253,0.3)',
        border: '1px solid rgba(81,197,253,0.5)',
        color: '#51c5fd',
        fontSize: 11,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
        transition: 'background 0.2s',
      }}
      title="Minimizar"
    >
      –
    </button>
  );

  return (
    <div
      id="floating-machina-avatar"
      style={style}
      role="img"
      aria-label="Machina"
      onClick={handleAvatarClick}
      title={voiceOutputEnabled ? (isListening ? 'Clique para parar de ouvir' : 'Clique para falar') : 'Voz desativada nas configurações'}
    >
      {minimizable && minimizeBtn}
      <MachinaAvatar active={active} listening={isListening} />
    </div>
  );
}

export default FloatingMachinaAvatar;
