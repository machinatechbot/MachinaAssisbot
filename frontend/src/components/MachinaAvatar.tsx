import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createMachinaAvatar, type MachinaAvatarHandle } from '../lib/machinaAvatar';
import { getTtsLevel } from '../lib/ttsLevel';

// Paleta neon (gradiente Grabient) — ciano #51c5fd é a cor principal
const COLOR_DEFAULT = '#51c5fd';     // Ciano neon - padrão/aguardando (principal)
const COLOR_THINKING = '#8be8ff';    // Ciano brilhante - pensando
const COLOR_LISTENING = '#8e6dfc';   // Roxo neon - ouvindo
const COLOR_COMMAND = '#fe2c80';     // Rosa neon - comando ativo
const COLOR_BG = '#03080c';          // Fundo escuro do dashboard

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
  /** Mostrar sistema neural cerebral atrás do avatar */
  showNeuralBrain?: boolean;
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
  showNeuralBrain = false,
}: MachinaAvatarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<MachinaAvatarHandle | null>(null);
  const brainRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef(active);
  const listeningRef = useRef(listening);
  const activeBrainRef = useRef(false);
  const listeningBrainRef = useRef(false);
  activeRef.current = active;
  listeningRef.current = listening;
  activeBrainRef.current = false;
  listeningBrainRef.current = false;

  // Estado reativo para cores do cérebro
  const [brainColor, setBrainColor] = useState<'#51c5fd' | '#8be8ff' | '#8e6dfc' | '#fe2c80'>(COLOR_DEFAULT);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handle = createMachinaAvatar(el, {
      modelUrl,
      followMouse,
      active: activeRef.current,
      listening: listeningRef.current,
      getSpeechLevel: getTtsLevel,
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

  // Atualizar refs do cérebro baseado nos props
  useEffect(() => {
    activeBrainRef.current = active;
    listeningBrainRef.current = listening;
  }, [active, listening]);

  // Efeito do cérebro neural esférico — atrás do avatar
  useEffect(() => {
    if (!showNeuralBrain) return;

    const brainEl = brainRef.current;
    if (!brainEl) return;

    const oldCanvas = brainEl.querySelector('canvas.neural-brain');
    if (oldCanvas) oldCanvas.remove();

    const canvas = document.createElement('canvas');
    canvas.className = 'neural-brain';
    Object.assign(canvas.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '0',
      opacity: '0.6',
    });

    const resize = () => {
      canvas.width = brainEl.clientWidth;
      canvas.height = brainEl.clientHeight;
    };
    resize();
    window.addEventListener('resize', resize);
    brainEl.appendChild(canvas);

    // Partículas na superfície de uma esfera (Fibonacci) — vetor unitário pré-computado
    const particleCount = 600;
    const sphereR = 0.45; // fração do menor dimensão do canvas
    const particles: {
      x: number; y: number; z: number; // posição unitária na esfera
      radius: number;
      opacity: number;
      phase: number;
    }[] = [];

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < particleCount; i++) {
      const y = 1 - (i / (particleCount - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      particles.push({
        x: r * Math.cos(theta),
        y,
        z: r * Math.sin(theta),
        radius: Math.random() * 1.5 + 0.8,
        opacity: Math.random() * 0.4 + 0.3,
        phase: Math.random() * Math.PI * 2,
      });
    }

    // Liga cada partícula às 3 vizinhas mais próximas (distância angular na
    // esfera). Pares aleatórios (método antigo) geravam linhas cruzando o
    // interior e quebavam a leitura de superfície esférica.
    const edges: [number, number, number][] = []; // [a, b, força]
    const edgeKeys = new Set<string>();
    const K = 3;
    for (let i = 0; i < particleCount; i++) {
      const a = particles[i];
      const near = Array.from({ length: particleCount }, (_, j) => j)
        .filter((j) => j !== i)
        .map((j) => {
          const b = particles[j];
          const dot = Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z));
          return { j, d: Math.acos(dot) };
        })
        .sort((p, q) => p.d - q.d)
        .slice(0, K);
      for (const { j, d } of near) {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (edgeKeys.has(key)) continue;
        edgeKeys.add(key);
        edges.push([i, j, Math.max(0.15, 1 - d / 0.35)]);
      }
    }

    const ctx = canvas.getContext('2d')!;
    let animationId: number;
    let time = 0;
    let targetR = parseInt(COLOR_DEFAULT.slice(1, 3), 16);
    let targetG = parseInt(COLOR_DEFAULT.slice(3, 5), 16);
    let targetB = parseInt(COLOR_DEFAULT.slice(5, 7), 16);
    let curR = targetR, curG = targetG, curB = targetB;

    function draw() {
      time += 0.005;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const R = Math.min(canvas.width, canvas.height) * sphereR;

      // Atualizar cor alvo
      if (activeBrainRef.current) {
        targetR = parseInt(COLOR_THINKING.slice(1, 3), 16);
        targetG = parseInt(COLOR_THINKING.slice(3, 5), 16);
        targetB = parseInt(COLOR_THINKING.slice(5, 7), 16);
      } else if (listeningBrainRef.current) {
        targetR = parseInt(COLOR_LISTENING.slice(1, 3), 16);
        targetG = parseInt(COLOR_LISTENING.slice(3, 5), 16);
        targetB = parseInt(COLOR_LISTENING.slice(5, 7), 16);
      } else {
        targetR = parseInt(COLOR_DEFAULT.slice(1, 3), 16);
        targetG = parseInt(COLOR_DEFAULT.slice(3, 5), 16);
        targetB = parseInt(COLOR_DEFAULT.slice(5, 7), 16);
      }
      curR += (targetR - curR) * 0.05;
      curG += (targetG - curG) * 0.05;
      curB += (targetB - curB) * 0.05;

      const color = `rgb(${Math.round(curR)},${Math.round(curG)},${Math.round(curB)})`;
      const colorDim = `rgba(${Math.round(curR)},${Math.round(curG)},${Math.round(curB)},0.25)`;

      // Rotação lenta da esfera inteira (mantém a forma esférica exata,
      // pois é rotação rígida dos vetores unitários)
      const rotY = time * 0.5;
      const rotX = time * 0.3;
      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX), sinX = Math.sin(rotX);

      const projected: { x: number; y: number; z: number }[] = [];

      particles.forEach((p, i) => {
        const wob = 1 + Math.sin(time * 1.2 + p.phase) * 0.03; // pulso sutil
        const px = p.x * R * wob;
        const py = p.y * R * wob;
        const pz = p.z * R * wob;

        // Rotação Y
        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;
        // Rotação X
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;

        // Perspective
        const perspective = 2.5;
        const scale = perspective / (perspective + z2 / R);
        projected[i] = {
          x: cx + x1 * scale,
          y: cy + y2 * scale,
          z: z2,
        };
      });

      // Desenhar edges primeiro (atrás), com opacidade proporcional à força
      ctx.lineWidth = 0.5;
      edges.forEach(([a, b, strength]) => {
        const pa = projected[a];
        const pb = projected[b];
        // Só desenhar edges que não estão muito atrás
        if (pa.z > -R * 0.2 && pb.z > -R * 0.2) {
          ctx.strokeStyle = `rgba(${Math.round(curR)},${Math.round(curG)},${Math.round(curB)},${0.25 * strength})`;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
      });

      // Desenhar partículas (frente primeiro)
      const sorted = projected
        .map((p, i) => ({ ...p, i }))
        .sort((a, b) => b.z - a.z);

      sorted.forEach(({ x, y, z, i }) => {
        const p = particles[i];
        const depthScale = 1 - Math.abs(z) / (R * 1.2);
        const size = p.radius * Math.max(0.3, depthScale);
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = p.opacity * Math.max(0.3, depthScale);
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      animationId = requestAnimationFrame(draw);
    }

    draw();

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener('resize', resize);
      brainEl.removeChild(canvas);
    };
  }, [showNeuralBrain]);

  return (
    <>
      <div
        ref={containerRef}
        className={className}
        style={{ width: '100%', height: '100%', ...style }}
        role="img"
        aria-label="Machina"
      />
      {showNeuralBrain && (
        <div ref={brainRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} />
      )}
    </>
  );
}

export default MachinaAvatar;
