import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../lib/store';
import { MachinaAvatar } from './MachinaAvatar';

interface FloatingMachinaAvatarProps {
  /** Tamanho do avatar em px. Padrão: 160. */
  size?: number;
  /** Intervalo de polling do estado, em ms. Padrão: 1500. */
  pollMs?: number;
  /** Se o avatar deve ser arrastável. Padrão: true. */
  draggable?: boolean;
}

/**
 * Avatar 3D flutuante fixo no canto inferior direito.
 * pointer-events: none no wrapper deixa o mouse passar para a interface.
 * O brilho "pensando" segue GET /v1/avatar/state, alimentado pelo assistente de voz.
 * Quando draggable é true, o usuário pode clicar e arrastar o avatar para qualquer lugar da tela.
 */
export function FloatingMachinaAvatar({
  size = 160,
  pollMs = 1500,
  draggable = true,
}: FloatingMachinaAvatarProps) {
  const voiceOutputEnabled = useAppStore((s) => s.settings.voiceOutputEnabled);
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState({ x: 16, y: 16 });

  // Polling do estado do avatar - sincronizado com voiceOutputEnabled
  useEffect(() => {
    if (!voiceOutputEnabled) {
      setActive(false);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        try {
          const res = await fetch('/v1/avatar/state', { signal: controller.signal });
          if (!res.ok) return;
          const data = await res.json();
          if (!cancelled) setActive(Boolean(data?.active));
        } finally {
          clearTimeout(timeout);
        }
      } catch {
        // servidor fora do ar: mantém o último estado
      }
    };
    tick();
    const id = setInterval(tick, pollMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [pollMs, voiceOutputEnabled]);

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
      isDragging = true;
      startX = e.clientX - position.x;
      startY = e.clientY - position.y;
      offsetX = e.clientX;
      offsetY = e.clientY;
      container.style.transition = 'none';
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      e.preventDefault();
      const newX = e.clientX - startX;
      const newY = e.clientY - startY;
      // Limites simples: não sair da viewport
      const maxX = window.innerWidth - size;
      const maxY = window.innerHeight - size * 1.15;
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
  }, [draggable, position, size, voiceOutputEnabled]);

  const style = useMemo(
    () => ({
      width: size,
      height: size * 1.15,
      position: 'fixed' as const,
      right: position.x,
      bottom: position.y,
      pointerEvents: 'none' as const,
      zIndex: 9999,
      left: 'auto',
      top: 'auto',
      display: voiceOutputEnabled ? 'block' : 'none',
    }),
    [size, position, voiceOutputEnabled],
  );

  return (
    <div
      id="floating-machina-avatar"
      style={style}
      role="img"
      aria-label="Machina"
    >
      <MachinaAvatar active={active} />
    </div>
  );
}

export default FloatingMachinaAvatar;
