import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { createMachinaAvatar, type MachinaAvatarHandle } from '../lib/machinaAvatar';

interface MachinaAvatarProps {
  className?: string;
  style?: CSSProperties;
  /** Brilho ciano pulsante (ligue enquanto o Machina "pensa" ou responde). */
  active?: boolean;
  /** Indica que está escutando (efeito visual diferente). */
  listening?: boolean;
  /** O rosto acompanha o mouse. Padrao: true. */
  followMouse?: boolean;
  /** Outro GLB, se quiser trocar o modelo. Padrao: /machina.glb */
  modelUrl?: string;
}

/**
 * Rosto 3D do Machina. Ocupa 100% do pai: defina largura e altura no pai,
 * por exemplo <div style={{ width: 280, height: 320 }}><MachinaAvatar /></div>
 */
export function MachinaAvatar({
  className,
  style,
  active = false,
  listening = false,
  followMouse = true,
  modelUrl,
}: MachinaAvatarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<MachinaAvatarHandle | null>(null);
  const activeRef = useRef(active);
  const listeningRef = useRef(listening);
  activeRef.current = active;
  listeningRef.current = listening;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handle = createMachinaAvatar(el, {
      modelUrl,
      followMouse,
      active: activeRef.current,
      listening: listeningRef.current,
      onError: (error) => console.warn('[Machina] avatar 3D indisponivel:', error),
    });
    handleRef.current = handle;
    return () => {
      handle.dispose();
      handleRef.current = null;
    };
  }, [modelUrl, followMouse]);

  useEffect(() => {
    handleRef.current?.setActive(active);
    handleRef.current?.setListening(listening);
  }, [active, listening]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ width: '100%', height: '100%', ...style }}
      role="img"
      aria-label="Machina"
    />
  );
}

export default MachinaAvatar;
