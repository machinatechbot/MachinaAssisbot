// Motor do HUD do Machina: desenha os gráficos em canvas com leituras reais do
// PC e dos modelos ("—" quando faltam) e liga a onda de voz / o núcleo ao áudio real do TTS.
//
// Portado do protótipo "machina-dashboard.html". O React renderiza o contêiner
// (MachinaHud.tsx) e este módulo preenche a marcação, sem estado do React no
// caminho quente (60 fps).
import { createMachinaAvatar, type MachinaAvatarHandle } from '../../lib/machinaAvatar';

import type { MailFeed } from '../../lib/mail';
import type { Candle, NewsItem, Quote } from '../../lib/world';

export type HudAction = 'live' | 'mute' | 'voice' | 'text' | 'repair' | 'apps' | 'settings' | 'news' | 'topics' | 'mail' | 'memories';

/** Notícias do globo e painel de mercado. */
export interface HudWorld {
  news: NewsItem[];
  quotes: Quote[];
  /** Ativo do gráfico. */
  asset: string;
  candles: Candle[];
}

export interface HudState {
  speaking: boolean;
  listening: boolean;
  thinking: boolean;
  memorizing: boolean;
  connected: boolean;
  /** Modo ao vivo (avatar flutuante) ligado. */
  live: boolean;
  muted: boolean;
  voiceError: string;
}

export interface HudTelemetry {
  totalTokens?: number;
  totalRequests?: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Medidas das últimas respostas, da mais antiga para a mais nova. */
  replies?: { tokensPerSec?: number; ttftMs?: number; totalMs?: number; complexity?: number }[];
  /** Leitura real do PC (psutil/pynvml). Ausente = "—". */
  hw?: {
    cpuPct: number;
    cpuTempC?: number | null;
    threads?: number;
    ramUsedGb: number;
    ramTotalGb: number;
    gpu?: { utilPct: number; memUsedGb: number; memTotalGb: number; tempC: number | null };
    disks?: { label: string; usedGb: number; totalGb: number }[];
    procs?: { name: string; pct: number }[];
  };
}

export interface HudOptions {
  onAction: (action: HudAction) => void;
  /** Clique numa luz do globo ou numa manchete. */
  onNews: (id: string) => void;
  /** Clique num ativo do painel de mercado. */
  onAsset: (id: string) => void;
  /** Clique numa mensagem da caixa de entrada. */
  onMail: (account: string, uid: number) => void;
  /** Amplitude (0..1) do áudio do TTS em reprodução; null se não houver analisador. */
  getLevel: () => number | null;
}

export interface HudHandle {
  setState: (patch: Partial<HudState>) => void;
  setTelemetry: (telemetry: HudTelemetry) => void;
  setWorld: (world: HudWorld) => void;
  /** Caixa de entrada; undefined enquanto a primeira busca não termina. */
  setMail: (mail?: MailFeed) => void;
  dispose: () => void;
}

type Ctx = CanvasRenderingContext2D;
type Fit = [Ctx, number, number, number];
type Row<T extends unknown[]> = T;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pad = (n: number, l = 2) => String(n).padStart(l, '0');
const fmt = (n: number) => Math.round(n).toLocaleString('pt-BR');

interface Dados {
  events: Row<[string, string]>[];
  evDays: number[];
}

function dadosIniciais(): Dados {
  return {
    events: [
      ['09:00', 'Standup do projeto'],
      ['11:30', 'Revisão de código'],
      ['14:50', 'Entrega da sprint'],
      ['16:00', 'Backup dos modelos'],
      ['18:30', 'Planejamento da semana'],
    ],
    evDays: [3, 10, 17, 22, 28],
  };
}

// polígonos grosseiros dos continentes (lon, lat) para o globo pontilhado
const LAND: [number, number][][] = [
  [[-168,66],[-150,70],[-125,70],[-95,72],[-80,70],[-62,60],[-55,50],[-67,45],[-76,38],[-81,30],[-82,25],[-90,29],[-97,26],[-105,20],[-95,16],[-86,14],[-80,8],[-92,15],[-105,23],[-112,30],[-118,34],[-124,40],[-125,49],[-135,58],[-150,60],[-165,60]],
  [[-80,8],[-72,12],[-62,10],[-52,4],[-35,-6],[-40,-22],[-48,-27],[-58,-38],[-65,-42],[-68,-52],[-73,-50],[-72,-35],[-71,-18],[-80,-5]],
  [[-10,36],[-9,44],[-2,48],[4,52],[8,58],[18,62],[28,70],[40,66],[38,56],[30,46],[22,40],[12,38],[2,37]],
  [[-17,21],[-10,35],[10,37],[32,31],[43,12],[51,11],[40,-12],[35,-25],[20,-35],[12,-18],[9,4],[-8,5],[-17,14]],
  [[28,48],[40,68],[70,73],[110,76],[150,70],[180,66],[160,52],[142,46],[130,35],[122,30],[120,22],[108,12],[100,2],[104,10],[92,22],[80,10],[72,20],[58,24],[48,30],[36,36],[40,48]],
  [[114,-22],[122,-18],[136,-12],[146,-18],[153,-27],[148,-38],[137,-35],[116,-35]],
  [[-55,60],[-45,60],[-20,70],[-20,80],[-60,82],[-72,76]],
];

const esc = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

function inPoly(pt: [number, number], poly: [number, number][]): boolean {
  let o = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) o = !o;
  }
  return o;
}

function buildGlobeDots(): [number, number][] {
  const dots: [number, number][] = [];
  for (let la = -84; la <= 84; la += 3) {
    const step = 3 / Math.max(0.25, Math.cos((la * Math.PI) / 180));
    for (let lo = -180; lo < 180; lo += step) {
      if (LAND.some((p) => inPoly([lo, la], p))) dots.push([lo, la]);
    }
  }
  return dots;
}

type Light = 'memory' | 'think' | 'speak';
const LIGHTS: Record<Light, string> = { memory: '47,140,255', think: '255,59,78', speak: '56,240,130' };

interface NetNode { x: number; y: number; z: number; light: Light; ph: number; s: number }

function buildNet(): { nodes: NetNode[]; edges: [number, number][] } {
  const lights = Object.keys(LIGHTS) as Light[];
  const nodes: NetNode[] = [];
  const edges: [number, number][] = [];
  const N = 720;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    const rad = Math.random() < 0.55 ? 1 : rnd(1.05, 1.28);
    nodes.push({
      x: Math.cos(a) * r * rad,
      y: y * rad,
      z: Math.sin(a) * r * rad,
      light: lights[Math.floor(Math.random() * lights.length)],
      ph: Math.random() * 6.28,
      s: rnd(0.7, 1.4),
    });
  }
  nodes.forEach((a, i) => {
    nodes
      .map((b, j) => [j, (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2] as [number, number])
      .filter((q) => q[0] !== i)
      .sort((p, q) => p[1] - q[1])
      .slice(0, 3)
      .forEach((q) => {
        if (q[1] < 0.5 && !edges.some(([a, b]) => a === q[0] && b === i)) edges.push([i, q[0]]);
      });
  });
  return { nodes, edges };
}

export function startHud(root: HTMLElement, opts: HudOptions): HudHandle {
  const $ = <T extends Element = HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const reduce =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const css = getComputedStyle(root);
  const C = (name: string) => css.getPropertyValue(name).trim();

  const D = dadosIniciais();
  let tel: HudTelemetry = {};
  let world: HudWorld = { news: [], quotes: [], asset: '', candles: [] };
  let shownProcs: NonNullable<HudTelemetry['hw']>['procs'];
  const st: HudState = { speaking: false, listening: false, thinking: false, memorizing: false, connected: false, live: false, muted: false, voiceError: '' };
  const think = { on: false, t0: 0, last: 0 };
  let perf = 0;
  let lvl = 0;
  let disposed = false;

  // séries dos gráficos
  const zeros = (n: number) => Array.from({ length: n }, () => 0);
  const H = { ram: zeros(40), vram: zeros(40), thr: zeros(40), act: zeros(36) };
  const hist: number[] = Array.from({ length: 500 }, () => 0.012 + Math.random() * 0.02);

  // ---------- canvas ----------
  function fit(c: HTMLCanvasElement): Fit {
    const r = c.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * d));
    const h = Math.max(1, Math.round(r.height * d));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const x = c.getContext('2d') as Ctx;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, w, h);
    return [x, w, h, d];
  }
  function grid(x: Ctx, w: number, h: number, d: number, cx = 8, cy = 4) {
    x.strokeStyle = 'rgba(79,227,255,.12)';
    x.lineWidth = d;
    x.beginPath();
    for (let i = 1; i < cy; i++) {
      const y = Math.round((h * i) / cy);
      x.moveTo(0, y);
      x.lineTo(w, y);
    }
    for (let i = 1; i < cx; i++) {
      const xx = Math.round((w * i) / cx);
      x.moveTo(xx, 0);
      x.lineTo(xx, h);
    }
    x.stroke();
  }
  function area(c: HTMLCanvasElement, data: number[], color = C('--cyan'), fill = true) {
    const [x, w, h, d] = fit(c);
    grid(x, w, h, d);
    const n = data.length;
    const p = data.map((v, i) => [(i / (n - 1)) * w, h - 2 * d - v * (h - 4 * d)]);
    if (fill) {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(79,227,255,.38)');
      g.addColorStop(1, 'rgba(79,227,255,.02)');
      x.beginPath();
      x.moveTo(0, h);
      p.forEach((q) => x.lineTo(q[0], q[1]));
      x.lineTo(w, h);
      x.closePath();
      x.fillStyle = g;
      x.fill();
    }
    x.beginPath();
    p.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])));
    x.strokeStyle = color;
    x.lineWidth = 1.6 * d;
    x.lineJoin = 'round';
    x.stroke();
    const e = p[n - 1];
    x.beginPath();
    x.arc(e[0] - 2 * d, e[1], 2.6 * d, 0, 7);
    x.fillStyle = '#fff';
    x.fill();
  }
  function bars(c: HTMLCanvasElement, data: number[], hot = 0.75) {
    const [x, w, h, d] = fit(c);
    const n = data.length;
    const bw = w / n;
    data.forEach((v, i) => {
      const bh = Math.max(2 * d, v * (h - 2 * d));
      x.fillStyle = v > hot ? C('--amber') : 'rgba(79,227,255,.75)';
      x.fillRect(i * bw + bw * 0.18, h - bh, bw * 0.64, bh);
    });
  }
  function candles(c: HTMLCanvasElement) {
    const [x, w, h, d] = fit(c);
    grid(x, w, h, d, 6, 3);
    const n = world.candles.length;
    if (!n) return;
    const lo = Math.min(...world.candles.map((k) => k.l));
    const hi = Math.max(...world.candles.map((k) => k.h));
    const bw = w / n;
    const Y = (v: number) => h * (0.95 - (0.9 * (v - lo)) / (hi - lo || 1));
    world.candles.forEach((k, i) => {
      const col = k.c >= k.o ? C('--green') : C('--red');
      x.strokeStyle = col;
      x.fillStyle = col;
      const cx = i * bw + bw / 2;
      x.lineWidth = d;
      x.beginPath();
      x.moveTo(cx, Y(k.h));
      x.lineTo(cx, Y(k.l));
      x.stroke();
      x.fillRect(cx - bw * 0.3, Math.min(Y(k.o), Y(k.c)), bw * 0.6, Math.max(d, Math.abs(Y(k.o) - Y(k.c))));
    });
  }
  function spark(c: HTMLCanvasElement) {
    const [x, w, h, d] = fit(c);
    x.beginPath();
    for (let i = 0; i < w; i += 2 * d) {
      const t = i / w;
      const v = Math.sin(t * 38 + perf * 0.004) * Math.sin(t * 7) * (0.25 + 0.55 * (think.on ? 1 : 0.35));
      const y = h / 2 + v * h * 0.42;
      if (i) x.lineTo(i, y);
      else x.moveTo(i, y);
    }
    x.strokeStyle = C('--cyan');
    x.lineWidth = 1.4 * d;
    x.stroke();
  }

  // ---------- DOM ----------
  const setBar = (el: Element | null, v: number) => (el as HTMLElement | null)?.style.setProperty('--v', String(clamp(v, 0, 100)));
  const txt = (sel: string, v: string) => {
    const el = $(sel);
    if (el) el.textContent = v;
  };

  function render() {
    txt('#stTxt', st.connected ? 'OPTIMAL' : 'OFFLINE');
    txt('#stPct', (st.connected ? 100 : 0) + '%');
    const chip = $('#modeChip');
    if (chip) {
      chip.textContent = !st.connected ? 'OFFLINE' : st.live ? 'AO VIVO' : 'ONLINE';
      chip.classList.toggle('live', st.connected);
    }
    const hw = tel.hw;
    const gpu = hw?.gpu;
    const gb = (used: number, total: number) => `${used.toFixed(1)} / ${total.toFixed(1)} GB`;
    const deg = (c: number | null | undefined) => (c == null ? '—' : `${Math.round(c)}°C`);
    txt('#ramTx', hw ? gb(hw.ramUsedGb, hw.ramTotalGb) : '—');
    txt('#vramTx', gpu ? `${gb(gpu.memUsedGb, gpu.memTotalGb)} // GPU MEMORY` : 'SEM LEITURA DE GPU');
    txt('#thrTx', `ACTIVE THREADS: ${hw?.threads ?? '—'} // CPU LOAD ${hw ? Math.round(hw.cpuPct) + '%' : '—'}`);
    setBar($('#tCpu'), hw?.cpuTempC ?? 0);
    setBar($('#tGpu'), gpu?.tempC ?? 0);
    txt('#tTx', `CPU ${deg(hw?.cpuTempC)} // GPU ${deg(gpu?.tempC)}`);
    const size = (v: number) => (v >= 1000 ? (v / 1024).toFixed(1) + ' TB' : Math.round(v) + ' GB');
    $('#disks').innerHTML = (hw?.disks ?? [])
      .map((d) => `<div class="r disk"><div class="sub" style="margin:0;color:var(--text)">${esc(d.label)} ${size(d.usedGb)} / ${size(d.totalGb)}</div><div class="bar" style="--v:${(d.usedGb / d.totalGb) * 100}"><i></i></div></div>`)
      .join('');
    if (hw?.procs !== shownProcs) {
      shownProcs = hw?.procs;
      txt('#procN', `${shownProcs?.length ?? '—'} ABERTOS`);
      $('#procL').innerHTML = (shownProcs ?? [])
        .map((p) => `<div class="mini"><span class="pn" title="${esc(p.name)}">${esc(p.name)}</span><em>${p.pct.toFixed(1)}%</em><div class="bar ${p.pct > 60 ? 'ok' : ''}" style="--v:${p.pct}"><i></i></div></div>`)
        .join('');
    }
    const gpuRows: [string, number | undefined][] = [
      ['CORE', gpu?.utilPct],
      ['MEM', gpu && (gpu.memUsedGb / gpu.memTotalGb) * 100],
    ];
    $('#gpuL').innerHTML = gpuRows
      .map(([n, v]) => `<div class="mini" style="grid-template-columns:3em 1fr 2.6em"><span>${n}</span><div class="bar" style="--v:${v ?? 0}"><i></i></div><span>${v == null ? '—' : Math.round(v) + '%'}</span></div>`)
      .join('');
    const last = tel.replies?.[tel.replies.length - 1];
    const num = (v: number | undefined) => (v == null ? '—' : fmt(v));
    const cx = last?.complexity;
    txt('#rd', cx == null ? '—' : Math.round(cx * 100) + '%');
    setBar($('#rdb'), (cx ?? 0) * 100);
    txt('#tc', num(tel.totalRequests));
    txt('#lt', last?.ttftMs == null ? '—' : fmt(last.ttftMs) + ' ms');
    txt('#tTot', num(tel.totalTokens));
    txt('#tIn', num(tel.inputTokens));
    txt('#tOut', num(tel.outputTokens));
    txt('#tRate', last?.tokensPerSec == null ? '—' : last.tokensPerSec.toFixed(1) + ' T/s');
    const share = tel.totalTokens && tel.outputTokens != null ? (tel.outputTokens / tel.totalTokens) * 100 : null;
    txt('#tEff', share == null ? '—' : Math.round(share) + '%');
    $('#ring')?.style.setProperty('--p', String(share ?? 0));
    $('#evL').innerHTML = D.events.map(([t2, s]) => `<div><b>${t2}</b><span>${s}</span></div>`).join('');
  }
  /** Remetente e assunto vêm de estranhos: tudo passa por esc(). */
  function mailPanel(mail?: MailFeed) {
    const today = new Date().toDateString();
    const rows = (mail?.messages ?? []).map((m) => {
      const when = new Date(m.date * 1000);
      const time =
        when.toDateString() === today
          ? when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : when.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      const box = mail?.accounts.find((a) => a.id === m.account)?.email ?? '';
      return `<button type="button" class="m${m.unread ? ' new' : ''}" data-account="${esc(m.account)}" data-uid="${m.uid}" title="${esc(`${m.unread ? 'Não lida · ' : ''}${m.address} → ${box}`)}"><svg aria-hidden="true"><use href="#ic-mail"/></svg><span class="f">${esc(m.from)}</span><span class="s">${esc(m.subject)}</span><span class="t">${time}</span></button>`;
    });
    const failed = (mail?.accounts ?? [])
      .filter((a) => a.error)
      .map((a) => `<p class="mnote bad">${esc(a.email)}: ${esc(a.error)}</p>`);
    let empty = '';
    if (!mail) empty = '<p class="mnote">Buscando e-mails…</p>';
    else if (!mail.accounts.length)
      empty = '<p class="mnote">Nenhuma conta conectada.</p><button type="button" class="chip gold" data-act="mail">CONECTAR E-MAIL</button>';
    else if (!rows.length && !failed.length) empty = '<p class="mnote">A caixa de entrada está vazia.</p>';
    $('#mail').innerHTML = failed.join('') + rows.join('') + empty;
    const unread = (mail?.accounts ?? []).reduce((n, a) => n + a.unread, 0);
    txt('#mailN', unread ? `${fmt(unread)} NÃO LIDA${unread > 1 ? 'S' : ''}` : '');
  }
  function calendar() {
    const n = new Date();
    const y = n.getFullYear();
    const m = n.getMonth();
    const first = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    let h = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((s) => `<span class="h">${s}</span>`).join('');
    for (let i = 0; i < first; i++) h += '<span class="d out">0</span>';
    for (let d = 1; d <= days; d++) {
      h += `<span class="d${d === n.getDate() ? ' today' : ''}${D.evDays.includes(d) ? ' ev' : ''}">${d}</span>`;
    }
    $('#calG').innerHTML = h;
  }
  function clock() {
    const n = new Date();
    txt('#clk', n.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    txt('#dt', n.toLocaleDateString('pt-BR'));
  }
  function encCode() {
    const a = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    txt('#enc', Array.from({ length: 8 }, () => a[Math.floor(Math.random() * a.length)]).join(''));
  }
  function axis() {
    const c = $<HTMLCanvasElement>('#cWave');
    const n = Math.floor(c.getBoundingClientRect().width / 4);
    const s = n / 30;
    $('#axis').innerHTML = Array.from({ length: 6 }, (_, i) => `<span>${i === 5 ? 'AGORA' : '-' + (s * (1 - i / 5)).toFixed(0) + 's'}</span>`).join('');
  }
  function voiceChip() {
    const [cls, label] = st.speaking
      ? ['speaking', 'FALANDO']
      : st.live && st.muted
        ? ['muted', 'MUDO']
        : st.listening
          ? ['listening', 'OUVINDO']
          : st.live && !st.voiceError
            ? ['', 'INICIANDO']
            : ['', 'PARADA'];
    const e = $('#vState');
    e.className = `chip state ${cls}`;
    e.textContent = label;
    $('[data-act="live"]').setAttribute('aria-pressed', String(st.live));
    const mute = $<HTMLButtonElement>('#vMute');
    mute.hidden = !st.live;
    mute.setAttribute('aria-pressed', String(st.muted));
    mute.textContent = st.muted ? 'VOLTAR A OUVIR' : 'MUTAR';
    const err = $('#vErr');
    err.hidden = !st.voiceError;
    if (err.textContent !== st.voiceError) err.textContent = st.voiceError;
  }

  // ---------- gráficos (1 Hz) ----------
  const push = (a: number[], v: number) => {
    a.push(clamp(v || 0, 0, 1));
    a.shift();
  };
  function drawCharts() {
    area($<HTMLCanvasElement>('#cRam'), H.ram);
    area($<HTMLCanvasElement>('#cVram'), H.vram);
    area($<HTMLCanvasElement>('#cThr'), H.thr, C('--cyan'), false);
    bars($<HTMLCanvasElement>('#cAct'), H.act);
    const rates = (tel.replies ?? []).map((m) => m.tokensPerSec ?? 0).slice(-44);
    const top = Math.max(1, ...rates);
    bars($<HTMLCanvasElement>('#cTok'), [...zeros(44 - rates.length), ...rates.map((v) => v / top)], 2);
    candles($<HTMLCanvasElement>('#cMk'));
  }
  function tick() {
    const { hw } = tel;
    push(H.ram, hw ? hw.ramUsedGb / hw.ramTotalGb : 0);
    push(H.vram, hw?.gpu ? hw.gpu.memUsedGb / hw.gpu.memTotalGb : 0);
    push(H.thr, (hw?.cpuPct ?? 0) / 100);
    push(H.act, (hw?.gpu?.utilPct ?? 0) / 100);
    render();
    drawCharts();
  }

  // ---------- onda de voz / nível ----------
  function pushLevel() {
    let v: number;
    if (st.speaking) {
      const real = opts.getLevel();
      v = real !== null ? Math.min(1, real * 1.4) : 0.2 + 0.5 * Math.abs(Math.sin(perf * 0.02) * Math.sin(perf * 0.0071 + 1));
    } else if (st.listening) {
      v = 0.06 + 0.22 * Math.abs(Math.sin(perf * 0.006)) * Math.random();
    } else {
      v = 0.012 + Math.random() * 0.02;
    }
    hist.push(v);
    while (hist.length > 400) hist.shift();
    const target = Math.max(st.speaking ? v : 0, st.listening ? 0.2 : 0);
    lvl += (target - lvl) * (target > lvl ? 0.6 : 0.25);
    root.style.setProperty('--lvl', lvl.toFixed(3));
  }
  function drawWave(c: HTMLCanvasElement) {
    const [x, w, h, d] = fit(c);
    const bw = 4 * d;
    const n = Math.floor(w / bw);
    const mid = h / 2;
    x.strokeStyle = 'rgba(79,227,255,.25)';
    x.lineWidth = d;
    x.beginPath();
    x.moveTo(0, mid);
    x.lineTo(w, mid);
    x.stroke();
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#b9f6ff');
    g.addColorStop(0.5, '#3fb8e8');
    g.addColorStop(1, '#b9f6ff');
    x.fillStyle = g;
    for (let i = 0; i < n; i++) {
      const v = hist[hist.length - n + i] ?? 0.01;
      const bh = Math.max(1.5 * d, Math.min(1, v * 1.7) * (h * 0.46));
      x.fillRect(i * bw, mid - bh, bw * 0.55, bh * 2);
    }
  }

  // ---------- núcleo neural ----------
  const net = buildNet();
  const gain: Record<Light, number> = { memory: 0, think: 0, speak: 0 }; // 0 = apagada
  let ay = 0;
  function drawNet() {
    const c = $<HTMLCanvasElement>('#net');
    const [x, w, h, d] = fit(c);
    const R = Math.min(w, h) * 0.38;
    const cx = w / 2;
    const cy = h / 2;
    if (!reduce) ay += 0.0028 + lvl * 0.01;
    // um estado se sobrepõe ao outro: enquanto fala ele segue pensando, e cada cor
    // acende rápido e se apaga em ~3 s, por cima da seguinte
    const on: Record<Light, number> = {
      memory: st.memorizing ? 1 : 0,
      think: st.thinking ? 1 : st.speaking ? 0.5 : 0,
      speak: st.speaking ? 1 : 0,
    };
    for (const k of Object.keys(gain) as Light[]) gain[k] += (on[k] - gain[k]) * (on[k] > gain[k] ? 0.12 : 0.015);
    // cada ponto pisca no seu tempo (até ~1,5 vez por segundo); os verdes seguem o volume da fala
    const lit = net.nodes.map((n) => {
      if (gain[n.light] < 0.01) return 0;
      const blink = reduce ? 0.7 : Math.max(0, Math.sin(perf * 0.0065 * n.s + n.ph)) ** 1.3;
      return gain[n.light] * blink * (n.light === 'speak' ? 0.25 + 0.75 * lvl : 1);
    });
    const ca = Math.cos(ay), sa = Math.sin(ay), tilt = 0.35, ct = Math.cos(tilt), stt = Math.sin(tilt);
    const P = net.nodes.map((n) => {
      const x1 = n.x * ca + n.z * sa;
      const z1 = -n.x * sa + n.z * ca;
      const y2 = n.y * ct - z1 * stt;
      const z2 = n.y * stt + z1 * ct;
      return { x: cx + x1 * R, y: cy + y2 * R, z: z2 };
    });
    const gl = x.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.02);
    gl.addColorStop(0, 'rgba(20,90,150,.05)');
    gl.addColorStop(0.85, 'rgba(40,150,220,.12)');
    gl.addColorStop(1, `rgba(120,230,255,${0.3 + lvl * 0.4})`);
    x.beginPath();
    x.arc(cx, cy, R * 1.02, 0, 7);
    x.fillStyle = gl;
    x.fill();
    x.lineWidth = 1.5 * d;
    x.strokeStyle = `rgba(120,230,255,${0.45 + lvl * 0.5})`;
    x.stroke();
    x.beginPath();
    x.arc(cx, cy, R * 1.5, 0, 7);
    x.strokeStyle = 'rgba(63,214,255,.08)';
    x.setLineDash([4 * d, 8 * d]);
    x.stroke();
    x.setLineDash([]);
    x.lineWidth = d;
    net.edges.forEach(([a, b]) => {
      const p = P[a], q = P[b];
      const al = clamp(0.12 + (p.z + q.z) * 0.12, 0.05, 0.4);
      const glow = Math.max(lit[a], lit[b]);
      const near = net.nodes[lit[a] > lit[b] ? a : b].light;
      x.strokeStyle = glow > 0.05 ? `rgba(${LIGHTS[near]},${al + glow * 0.5})` : `rgba(80,130,170,${al * 0.55})`;
      x.beginPath();
      x.moveTo(p.x, p.y);
      x.lineTo(q.x, q.y);
      x.stroke();
    });
    P.map((_, i) => i)
      .sort((a, b) => P[a].z - P[b].z)
      .forEach((i) => {
        const p = P[i], n = net.nodes[i];
        const dep = clamp(0.55 + p.z * 0.25, 0.3, 1);
        const v = lit[i];
        const r = (1 + 1.2 * dep) * d * (1 + v * 1.8);
        x.globalAlpha = dep * (0.3 + 0.7 * v);
        x.fillStyle = v > 0.05 ? `rgb(${LIGHTS[n.light]})` : 'rgb(74,104,130)';
        x.shadowColor = x.fillStyle;
        x.shadowBlur = v > 0.05 ? 20 * v * d : 0;
        x.beginPath();
        x.arc(p.x, p.y, r, 0, 7);
        x.fill();
      });
    x.globalAlpha = 1;
    x.shadowBlur = 0;
  }

  // ---------- globo ----------
  const dots = buildGlobeDots();
  let gl0 = -30;
  let lights: { id: string; x: number; y: number }[] = []; // em px da tela, para o clique
  function drawGlobe() {
    const c = $<HTMLCanvasElement>('#globe');
    const [x, w, h, d] = fit(c);
    const R = Math.min(w, h) / 2 - 2 * d;
    const cx = w / 2;
    const cy = h / 2;
    if (!reduce) gl0 += 0.12;
    const g = x.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
    g.addColorStop(0, 'rgba(80,200,255,.30)');
    g.addColorStop(1, 'rgba(10,60,110,.5)');
    x.beginPath();
    x.arc(cx, cy, R, 0, 7);
    x.fillStyle = g;
    x.fill();
    x.strokeStyle = 'rgba(140,235,255,.85)';
    x.lineWidth = 1.6 * d;
    x.stroke();
    const lam0 = (gl0 * Math.PI) / 180;
    const phi0 = 0.38;
    const pr = (lo: number, la: number) => {
      const l = (lo * Math.PI) / 180 - lam0;
      const p = (la * Math.PI) / 180;
      const cosc = Math.sin(phi0) * Math.sin(p) + Math.cos(phi0) * Math.cos(p) * Math.cos(l);
      return {
        x: cx + R * Math.cos(p) * Math.sin(l),
        y: cy - R * (Math.cos(phi0) * Math.sin(p) - Math.sin(phi0) * Math.cos(p) * Math.cos(l)),
        v: cosc > 0,
      };
    };
    x.lineWidth = d;
    x.strokeStyle = 'rgba(120,220,255,.16)';
    for (let la = -60; la <= 60; la += 30) {
      x.beginPath();
      let s = false;
      for (let lo = -180; lo <= 180; lo += 6) {
        const q = pr(lo, la);
        if (q.v) {
          if (s) x.lineTo(q.x, q.y);
          else x.moveTo(q.x, q.y);
          s = true;
        } else s = false;
      }
      x.stroke();
    }
    for (let lo = -180; lo < 180; lo += 30) {
      x.beginPath();
      let s = false;
      for (let la = -90; la <= 90; la += 6) {
        const q = pr(lo, la);
        if (q.v) {
          if (s) x.lineTo(q.x, q.y);
          else x.moveTo(q.x, q.y);
          s = true;
        } else s = false;
      }
      x.stroke();
    }
    x.fillStyle = 'rgba(160,245,255,.95)';
    const r = 2 * d;
    dots.forEach(([lo, la]) => {
      const q = pr(lo, la);
      if (q.v) x.fillRect(q.x - r / 2, q.y - r / 2, r, r);
    });
    // notícias: luzes douradas; as 5 mais relevantes são maiores
    lights = [];
    x.shadowColor = '#ffb23e';
    const spots = new Map<string, number>();
    world.news.forEach((n, i) => {
      const turn = spots.get(n.place) ?? 0;
      spots.set(n.place, turn + 1);
      const away = turn ? 5 : 0; // várias no mesmo lugar abrem em roda
      const q = pr(n.lon + away * Math.cos(turn * 1.3), n.lat + away * Math.sin(turn * 1.3));
      if (!q.v) return;
      const beat = reduce ? 0.7 : 0.5 + 0.5 * Math.sin(perf * 0.005 + i * 1.7);
      const size = (i < 5 ? 4.2 : 2.8) * d;
      x.shadowBlur = (6 + 14 * beat) * d;
      x.fillStyle = `rgba(255,196,84,${0.45 + 0.55 * beat})`;
      x.beginPath();
      x.arc(q.x, q.y, size * (0.75 + 0.35 * beat), 0, 7);
      x.fill();
      if (i < 5) {
        x.strokeStyle = `rgba(255,196,84,${0.7 * (1 - beat)})`;
        x.beginPath();
        x.arc(q.x, q.y, size * (1.2 + 1.6 * beat), 0, 7);
        x.stroke();
      }
      lights.push({ id: n.id, x: q.x / d, y: q.y / d });
    });
    x.shadowBlur = 0;
  }

  function lightAt(e: MouseEvent): string | undefined {
    const c = $<HTMLCanvasElement>('#globe');
    const box = c.getBoundingClientRect();
    const k = c.clientWidth ? box.width / c.clientWidth : 1; // o HUD usa zoom em telas baixas
    const near = lights
      .map((p) => ({ id: p.id, far: Math.hypot(box.left + p.x * k - e.clientX, box.top + p.y * k - e.clientY) }))
      .sort((a, b) => a.far - b.far)[0];
    return near && near.far < 16 ? near.id : undefined;
  }
  function worldPanels() {
    const spots = ['tl', 'tr', 'bl', 'br'];
    $('#tags').innerHTML = world.news
      .slice(0, spots.length)
      .map((n, i) => `<button type="button" class="tag ${spots[i]}" data-news="${esc(n.id)}" title="${esc(n.title)}"><b>${esc(n.place.toUpperCase())}</b><span>${esc(n.title)}</span></button>`)
      .join('');
    $('#newsEmpty').hidden = world.news.length > 0;
    const old = Date.now() / 1000 - 1800;
    $('#mkRows').innerHTML = world.quotes
      .map((q) => {
        const digits = q.price >= 10000 ? 0 : q.price >= 10 ? 2 : 4;
        const price = q.price.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
        const when = new Date(q.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        return `<button type="button" class="row${q.time < old ? ' old' : ''}" data-asset="${esc(q.id)}" aria-pressed="${q.id === world.asset}" title="Última cotação: ${when}"><span>${esc(q.name)}</span><span class="${q.change >= 0 ? 'up' : 'dn'}">${q.change >= 0 ? '+' : ''}${q.change.toFixed(2)}%</span><span>${price}</span></button>`;
      })
      .join('');
    const shown = world.quotes.find((q) => q.id === world.asset);
    txt('#mkName', shown ? `${shown.name}${shown.unit ? ` (${shown.unit})` : ''} // ${world.asset === 'WDO' ? 'VELAS DE 15 MIN' : 'VELAS DE 1 H'}` : 'SEM COTAÇÕES AGORA');
    candles($<HTMLCanvasElement>('#cMk'));
  }

  function drawThink() {
    const ms = think.on ? perf - think.t0 : (tel.replies?.[tel.replies.length - 1]?.totalMs ?? think.last);
    txt('#tt', ms ? `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}.${pad(Math.floor(ms / 10) % 100)}s` : '—');
  }

  // ---------- avatar 3D central ----------
  let avatar: MachinaAvatarHandle | null = null;
  const mechaEl = $('#mecha');
  if (mechaEl) {
    avatar = createMachinaAvatar(mechaEl, {
      followMouse: true,
      getSpeechLevel: () => (st.speaking ? lvl : null),
      onError: (error) => console.error('[Machina HUD] avatar 3D falhou ao carregar:', error),
    });
  }
  const syncAvatar = () => {
    avatar?.setActive(st.speaking || st.thinking);
    avatar?.setListening(st.listening);
  };

  // ---------- loop ----------
  let raf = 0;
  let wc = 0;
  function frame(t: number) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    perf = t;
    wc++;
    if (wc % 2 === 0) pushLevel();
    drawNet();
    drawWave($<HTMLCanvasElement>('#cWave'));
    drawThink();
    spark($<HTMLCanvasElement>('#cTw'));
    if (wc % 3 === 0) drawGlobe();
  }

  // ---------- eventos ----------
  const onClick = (e: Event) => {
    const target = e.target as Element | null;
    const btn = target?.closest('[data-act]') as HTMLElement | null;
    if (btn && root.contains(btn)) {
      opts.onAction(btn.dataset.act as HudAction);
      return;
    }
    const pick = target?.closest<HTMLElement>('[data-news],[data-asset],[data-uid]');
    if (pick?.dataset.news) opts.onNews(pick.dataset.news);
    if (pick?.dataset.asset) opts.onAsset(pick.dataset.asset);
    if (pick?.dataset.uid) opts.onMail(pick.dataset.account ?? '', Number(pick.dataset.uid));
    if (target?.id === 'globe') {
      const id = lightAt(e as MouseEvent);
      if (id) opts.onNews(id);
    }
    if (target?.closest('#modeChip')) opts.onAction('settings');
  };
  root.addEventListener('click', onClick);
  const onMove = (e: MouseEvent) => {
    const c = e.target as HTMLElement;
    if (c.id === 'globe') c.style.cursor = lightAt(e) ? 'pointer' : '';
  };
  root.addEventListener('mousemove', onMove);

  const resizeObs = new ResizeObserver(() => {
    drawCharts();
    axis();
  });
  resizeObs.observe(root);

  // ---------- init ----------
  encCode();
  calendar();
  mailPanel();
  clock();
  render();
  axis();
  voiceChip();
  syncAvatar();
  tick();
  const timers = [window.setInterval(clock, 15000), window.setInterval(tick, 1000)];
  raf = requestAnimationFrame(frame);

  return {
    setState(patch) {
      const wasThinking = st.thinking;
      Object.assign(st, patch);
      if (st.thinking && !wasThinking) {
        think.on = true;
        think.t0 = perf;
      } else if (!st.thinking && wasThinking) {
        think.on = false;
        think.last = perf - think.t0;
      }
      voiceChip();
      syncAvatar();
      render();
    },
    setTelemetry(telemetry) {
      tel = telemetry;
      render();
    },
    setWorld(next) {
      world = next;
      worldPanels();
    },
    setMail: mailPanel,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearInterval(t));
      resizeObs.disconnect();
      root.removeEventListener('click', onClick);
      root.removeEventListener('mousemove', onMove);
      avatar?.dispose();
      avatar = null;
    },
  };
}
