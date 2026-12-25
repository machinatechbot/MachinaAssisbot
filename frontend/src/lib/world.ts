import { apiFetch } from './api';

/** Notícia com lugar no globo, da mais para a menos relevante. */
export interface NewsItem {
  id: string;
  title: string;
  source: string;
  published: number;
  /** Quantos veículos deram a notícia (até 5). */
  outlets: number;
  /** Assunto marcado que a trouxe; vazio = destaque do mundo. */
  topic: string;
  place: string;
  lat: number;
  lon: number;
}

export interface NewsFeed {
  topics: string[];
  trending: string[];
  items: NewsItem[];
}

export interface Quote {
  id: string;
  name: string;
  unit: string;
  price: number;
  change: number;
  time: number;
}

export type Candle = Record<'t' | 'o' | 'h' | 'l' | 'c', number>;

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await apiFetch(`/v1/world/${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Erro ${res.status}`);
  return res.json();
}

export const fetchNews = (topic = '') => call<NewsFeed>(`news?topic=${encodeURIComponent(topic)}`);
export const saveTopics = (topics: string[]) => call<{ topics: string[] }>('topics', 'PUT', { topics });
export const openNews = (id: string) => call('open', 'POST', { id });
export const fetchQuotes = () => call<{ quotes: Quote[] }>('markets').then((r) => r.quotes);
export const fetchCandles = (id: string) => call<{ candles: Candle[] }>(`chart/${id}`).then((r) => r.candles);

/** Espalha `n` janelas em grade solta: cada uma tem sua área, com um desvio fixo. */
export function scatter(n: number, width: number, height: number, card = { w: 250, h: 150 }) {
  const cols = Math.max(1, Math.min(n, Math.floor(width / card.w), Math.ceil(Math.sqrt((n * width) / height / 1.6))));
  const rows = Math.ceil(n / cols);
  const cellW = width / cols;
  const cellH = height / rows;
  return Array.from({ length: n }, (_, i) => ({
    x: (i % cols) * cellW + Math.max(0, cellW - card.w) * (0.25 + 0.5 * ((i * 0.618) % 1)),
    y: Math.floor(i / cols) * cellH + Math.max(0, cellH - card.h) * (0.25 + 0.5 * ((i * 0.382) % 1)),
  }));
}
