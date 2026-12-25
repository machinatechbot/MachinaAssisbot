import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { openNews, scatter, type NewsItem } from '../../lib/world';
import './newsLayer.css';

const TOP = 5;
/** Tempo com todas abertas antes de ficarem só as mais relevantes. */
const ALL_MS = 15_000;

function ago(seconds: number): string {
  const min = Math.max(1, Math.round((Date.now() / 1000 - seconds) / 60));
  return min < 60 ? `há ${min} min` : `há ${Math.round(min / 60)} h`;
}

function Card({ item, top, spot, onClose }: { item: NewsItem; top: boolean; spot: { x: number; y: number }; onClose: () => void }) {
  const [pos, setPos] = useState(spot);
  const [front, setFront] = useState(false);
  const grab = useRef<{ x: number; y: number } | null>(null);

  const down = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest('button')) return;
    grab.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setFront(true);
  };
  const move = (e: PointerEvent) => {
    if (grab.current) setPos({ x: e.clientX - grab.current.x, y: e.clientY - grab.current.y });
  };
  const up = () => {
    grab.current = null;
    setFront(false);
  };

  return (
    <article
      className={`ncard${top ? ' top' : ''}`}
      style={{ left: pos.x, top: pos.y, zIndex: front ? 2 : 1 }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <header>
        <b>{item.place}</b>
        {item.topic && <em>{item.topic}</em>}
        <button type="button" onClick={onClose} aria-label={`Fechar: ${item.title}`}>
          ×
        </button>
      </header>
      <p>{item.title}</p>
      <footer>
        <span>
          {item.source} · {ago(item.published)}
        </span>
        <button
          type="button"
          onClick={() => openNews(item.id).catch((e: Error) => toast.error(e.message))}
        >
          LER
        </button>
      </footer>
    </article>
  );
}

interface NewsLayerProps {
  /** Notícias abertas, da mais para a menos relevante. */
  items: NewsItem[];
  /** Muda a cada pedido de abrir; recomeça a contagem para ficar só com as principais. */
  request: number;
  onChange: (items: NewsItem[]) => void;
}

/** Janelinhas de notícias sobre a dashboard: abrem todas e depois ficam as 5 principais. */
export function NewsLayer({ items, request, onChange }: NewsLayerProps) {
  const [keep, setKeep] = useState(false);
  const latest = useRef({ items, onChange });
  latest.current = { items, onChange };
  const many = items.length > TOP;

  // só a cada pedido: fechar uma não pode mexer no lugar das outras
  const spots = useMemo(() => {
    const layout = scatter(items.length, window.innerWidth - 40, window.innerHeight - 90);
    return Object.fromEntries(items.map((n, i) => [n.id, { x: layout[i].x + 20, y: layout[i].y + 15 }]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  useEffect(() => setKeep(false), [request]);

  useEffect(() => {
    if (!many || keep) return;
    const timer = window.setTimeout(() => latest.current.onChange(latest.current.items.slice(0, TOP)), ALL_MS);
    return () => window.clearTimeout(timer);
  }, [request, many, keep]);

  useEffect(() => {
    if (!items.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) latest.current.onChange([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items.length]);

  if (!items.length) return null;
  return createPortal(
    <div className="nlayer" role="region" aria-label="Notícias abertas">
      {items.map((n, i) => (
        <Card
          key={`${n.id}-${request}`}
          item={n}
          top={i < TOP}
          spot={spots[n.id] ?? { x: window.innerWidth / 2 - 125 + i * 14, y: window.innerHeight / 2 - 75 + i * 14 }}
          onClose={() => onChange(items.filter((o) => o.id !== n.id))}
        />
      ))}
      <div className="nbar">
        {many && !keep && <span>Em instantes ficam só as {TOP} principais; as outras voltam para o globo.</span>}
        {many && !keep && (
          <button type="button" onClick={() => setKeep(true)}>
            MANTER TODAS
          </button>
        )}
        {many && (
          <button type="button" onClick={() => onChange(items.slice(0, TOP))}>
            SÓ AS {TOP} PRINCIPAIS
          </button>
        )}
        <button type="button" onClick={() => onChange([])}>
          FECHAR TUDO
        </button>
      </div>
    </div>,
    document.body,
  );
}
