// Motor do HUD do Machina: desenha gráficos em canvas, simula a telemetria de
// hardware e liga a onda de voz / o núcleo ao áudio real do TTS.
//
// Portado do protótipo "machina-dashboard.html". O React renderiza o contêiner
// (MachinaHud.tsx) e este módulo preenche a marcação, sem estado do React no
// caminho quente (60 fps).
import { createMachinaAvatar, type MachinaAvatarHandle } from '../../lib/machinaAvatar';

export type HudAction = 'voice' | 'text' | 'repair' | 'apps' | 'settings';

export interface HudState {
  speaking: boolean;
  listening: boolean;
  thinking: boolean;
  connected: boolean;
}

export interface HudTelemetry {
  totalTokens?: number;
  totalRequests?: number;
  /** Leitura real do PC (psutil/pynvml). Ausente = continua simulado. */
  hw?: {
    cpuPct: number;
    ramUsedGb: number;
    ramTotalGb: number;
    gpu?: { utilPct: number; memUsedGb: number; memTotalGb: number; tempC: number | null };
    disks?: { label: string; usedGb: number; totalGb: number }[];
    procs?: { name: string; pct: number }[];
  };
}

export interface HudOptions {
  onAction: (action: HudAction) => void;
  /** Amplitude (0..1) do áudio do TTS em reprodução; null se não houver analisador. */
  getLevel: () => number | null;
}

export interface HudHandle {
  setState: (patch: Partial<HudState>) => void;
  setTelemetry: (telemetry: HudTelemetry) => void;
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
  ram: [number, number];
  vram: [number, number];
  cpu: number;
  threads: number;
  tCpu: number;
  tGpu: number;
  disks: Row<[string, [number, number]]>[];
  procs: Row<[string, string, string, number]>[];
  running: Row<[string, number]>[];
  gpu: Row<[string, number]>[];
  think: { depth: number; cycles: number; latency: number; last: number };
  tokens: { input: number; output: number; rate: number; eff: number };
  markets: Row<[string, number, number]>[];
  news: Row<[string, string, string]>[];
  mail: Row<[string, string, string]>[];
  events: Row<[string, string]>[];
  evDays: number[];
}

function dadosIniciais(): Dados {
  return {
    ram: [13.4, 32],
    vram: [11.0, 16],
    cpu: 34,
    threads: 130,
    tCpu: 58,
    tGpu: 64,
    disks: [
      ['SSD 1 (C:)', [478, 1000]],
      ['SSD 2 (D:)', [1190, 2000]],
      ['HDD 3 (E:)', [1900, 2000]],
    ],
    procs: [
      ['python.exe', 'ACTIVE', 'ic-script', 72],
      ['voice_sys.exe', '', 'ic-voice', 58],
      ['compiler.exe', '', 'ic-terminal', 64],
      ['data_core.exe', '', 'ic-database', 38],
      ['sys_monitor.exe', '', 'ic-monitor', 30],
    ],
    running: [
      ['jarvis_core', 66],
      ['kokoro_tts', 58],
      ['ollama_serve', 34],
      ['gpu_render', 22],
      ['net_daemon', 18],
    ],
    gpu: [
      ['CORE', 22],
      ['MEM', 22],
      ['ENC', 23],
    ],
    think: { depth: 92, cycles: 4612, latency: 558, last: 3480 },
    tokens: { input: 12540, output: 2880, rate: 412, eff: 97.4 },
    markets: [
      ['IBOV', 1.58, 128456],
      ['S&P 500', 0.85, 5182],
      ['NASDAQ', -0.44, 18230],
      ['BTC/USD', 1.7, 98650],
      ['USD/BRL', -0.25, 5.42],
    ],
    news: [
      ['ny', 'NEW YORK', 'AI Summit opens'],
      ['ld', 'LONDON', 'Global Digital Accord'],
      ['cai', 'CAIRO', 'Fiber infrastructure upgrade'],
      ['tk', 'TOKYO', 'Quantum computing milestone'],
      ['sp', 'SÃO PAULO', 'Tech hub expansion'],
      ['sy', 'SYDNEY', 'Regional cyber resilience'],
    ],
    mail: [
      ['machina_command', 'Instalar patch de segurança do sistema', '01:25'],
      ['sys_monitor', 'Calibração do sistema concluída', '01:35'],
      ['ai_updates', 'Novo modelo local disponível', '16:45'],
      ['security', 'Nível de acesso e segurança atualizado', '03:15'],
      ['scheduler', 'Backup semanal agendado', '02:15'],
      ['maintenance', 'Rotina de manutenção concluída', '07:40'],
    ],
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

interface NetNode { x: number; y: number; z: number; col: string; ph: number; s: number }

function buildNet(): { nodes: NetNode[]; edges: [number, number][] } {
  const pal = ['#4fe3ff', '#4fe3ff', '#2f8cff', '#2f8cff', '#ff4fa3', '#ffd34f', '#ffffff', '#2ff3d0'];
  const nodes: NetNode[] = [];
  const edges: [number, number][] = [];
  const N = 180;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    const rad = Math.random() < 0.55 ? 1 : rnd(1.08, 1.55);
    nodes.push({
      x: Math.cos(a) * r * rad,
      y: y * rad,
      z: Math.sin(a) * r * rad,
      col: pal[Math.floor(Math.random() * pal.length)],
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
        if (q[1] < 0.5) edges.push([i, q[0]]);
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
  let realTokens: number | null = null;
  let hw: HudTelemetry['hw'] | null = null;
  const st: HudState = { speaking: false, listening: false, thinking: false, connected: false };
  const think = { on: false, t0: 0 };
  let perf = 0;
  let lvl = 0;
  let disposed = false;

  // séries dos gráficos
  const series = (n: number, v: number, j: number) => Array.from({ length: n }, () => clamp(v + rnd(-j, j), 0, 1));
  const H = {
    ram: series(40, 0.42, 0.04),
    vram: series(40, 0.68, 0.05),
    thr: series(40, 0.4, 0.25),
    act: series(36, 0.4, 0.3),
    tok: series(44, 0.5, 0.3),
  };
  let px = 50;
  const cndl = Array.from({ length: 34 }, () => {
    const o = px;
    const c = clamp(o + rnd(-6, 7), 12, 90);
    px = c;
    return { o, c, h: Math.max(o, c) + rnd(0, 4), l: Math.min(o, c) - rnd(0, 4) };
  });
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
    const n = cndl.length;
    const bw = w / n;
    const Y = (v: number) => h - (v / 100) * h;
    cndl.forEach((k, i) => {
      const up = k.c >= k.o;
      const col = up ? C('--green') : C('--red');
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
      chip.textContent = st.connected ? 'MODO LIVE' : 'OFFLINE';
      chip.classList.toggle('live', st.connected);
    }
    txt('#ramTx', `${D.ram[0].toFixed(1)} / ${D.ram[1]} GB // DDR5`);
    txt('#vramTx', `${D.vram[0].toFixed(1)} / ${D.vram[1]} GB // GPU MEMORY`);
    txt('#thrTx', `ACTIVE THREADS: ${D.threads} // CPU LOAD ${Math.round(D.cpu)}%`);
    setBar($('#tCpu'), D.tCpu);
    setBar($('#tGpu'), D.tGpu);
    txt('#tTx', `CPU ${Math.round(D.tCpu)}°C // GPU ${Math.round(D.tGpu)}°C`);
    $('#disks').innerHTML = D.disks
      .map(([n, [u, t]]) => `<div class="r"><div class="sub" style="margin:0;color:var(--text)">${n}: ${u >= 1000 ? (u / 1000).toFixed(1) + ' TB' : Math.round(u) + ' GB'} / ${t >= 1000 ? t / 1000 + ' TB' : t + ' GB'}</div><div class="bar" style="--v:${(u / t) * 100}"><i></i></div></div>`)
      .join('');
    $('#procL').innerHTML = D.procs
      .map(([n, s, ic, v]) => `<div class="pi"><div class="ico"><svg><use href="#${ic}"/></svg></div><div><div class="n">${n.toUpperCase()}${s ? ` // <em>${s}</em>` : ''}</div><div class="bar ${v > 60 ? 'ok' : ''}" style="--v:${v}"><i></i></div></div></div>`)
      .join('');
    $('#procR').innerHTML = D.running
      .map(([n, v]) => `<div class="mini"><span>${n}</span><div class="bar" style="--v:${v}"><i></i></div></div>`)
      .join('');
    $('#gpuL').innerHTML = D.gpu
      .map(([n, v]) => `<div class="mini" style="grid-template-columns:3em 1fr 2.6em"><span>${n}</span><div class="bar" style="--v:${v}"><i></i></div><span>${Math.round(v)}%</span></div>`)
      .join('');
    txt('#rd', D.think.depth + '%');
    setBar($('#rdb'), D.think.depth);
    txt('#tc', fmt(D.think.cycles));
    txt('#lt', Math.round(D.think.latency) + 'ms');
    const t = D.tokens;
    const tot = realTokens ?? t.input + t.output;
    txt('#tTot', fmt(tot));
    txt('#tIn', realTokens == null ? fmt(t.input) : '—');
    txt('#tOut', realTokens == null ? fmt(t.output) : '—');
    txt('#tRate', Math.round(t.rate) + ' T/s');
    txt('#tEff', t.eff.toFixed(1) + '%');
    $('#ring')?.style.setProperty('--p', String(t.eff));
    $('#mkRows').innerHTML = D.markets
      .map(([n, p, v]) => `<div class="row"><span>${n}</span><span class="${p >= 0 ? 'up' : 'dn'}">${p >= 0 ? '+' : ''}${p.toFixed(2)}%</span><span>[${v > 1000 ? fmt(v) : v.toFixed(2)}]</span></div>`)
      .join('');
    $('#tags').innerHTML = D.news.map(([k, c, t2]) => `<div class="tag ${k}"><b>${c}:</b>${t2}</div>`).join('');
    $('#mail').innerHTML = D.mail
      .map(([f, s, t2]) => `<div class="m"><svg><use href="#ic-mail"/></svg><span class="f">${f.toUpperCase()}</span><span class="s">${s}</span><span class="t">${t2}</span></div>`)
      .join('');
    $('#evL').innerHTML = D.events.map(([t2, s]) => `<div><b>${t2}</b><span>${s}</span></div>`).join('');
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
    txt('#clk', n.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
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
    const e = $('#vState');
    e.className = 'chip state' + (st.speaking ? ' speaking' : st.listening ? ' listening' : '');
    e.textContent = st.speaking ? 'SPEAKING' : st.listening ? 'LISTENING' : 'IDLE';
    $('[data-act="voice"]')?.setAttribute('aria-pressed', String(st.listening));
  }

  // ---------- simulação da telemetria (1 Hz) ----------
  const walk = (a: number[], v: number, j: number) => {
    a.push(clamp(v + rnd(-j, j), 0, 1));
    a.shift();
  };
  function drawCharts() {
    area($<HTMLCanvasElement>('#cRam'), H.ram);
    area($<HTMLCanvasElement>('#cVram'), H.vram);
    area($<HTMLCanvasElement>('#cThr'), H.thr, C('--cyan'), false);
    bars($<HTMLCanvasElement>('#cAct'), H.act);
    bars($<HTMLCanvasElement>('#cTok'), H.tok, 0.8);
    candles($<HTMLCanvasElement>('#cMk'));
  }
  function tick() {
    if (hw) {
      // Leitura real (psutil/pynvml): substitui a simulação em vez de somar ruído.
      D.ram = [hw.ramUsedGb, hw.ramTotalGb];
      D.cpu = hw.cpuPct;
      D.tCpu = clamp(D.tCpu + rnd(-1, 1), 30, 90);
      if (hw.gpu) {
        D.vram = [hw.gpu.memUsedGb, hw.gpu.memTotalGb];
        D.tGpu = hw.gpu.tempC ?? D.tGpu;
      } else {
        D.vram[0] = clamp(D.vram[0] + rnd(-0.12, 0.14), 8, 14);
        D.tGpu = clamp(D.tGpu + rnd(-2, 2), 48, 82);
      }
      if (hw.disks?.length) {
        D.disks = hw.disks.map((d) => [d.label, [d.usedGb, d.totalGb]]);
      }
      if (hw.procs?.length) {
        const icons = ['ic-script', 'ic-voice', 'ic-terminal', 'ic-database', 'ic-monitor'];
        D.procs = hw.procs
          .slice(0, 5)
          .map((p, i) => [p.name, i === 0 ? 'ACTIVE' : '', icons[i % icons.length], p.pct]);
      }
    } else {
      D.ram[0] = clamp(D.ram[0] + rnd(-0.15, 0.17), 10, 22);
      D.vram[0] = clamp(D.vram[0] + rnd(-0.12, 0.14), 8, 14);
      D.cpu = clamp(D.cpu + rnd(-6, 6), 12, 85);
      D.tCpu = clamp(D.tCpu + rnd(-2, 2), 45, 78);
      D.tGpu = clamp(D.tGpu + rnd(-2, 2), 48, 82);
      D.procs.forEach((p) => (p[3] = clamp(p[3] + rnd(-8, 8), 15, 90)));
    }
    D.threads = Math.round(clamp(D.threads + rnd(-4, 4), 100, 170));
    D.running.forEach((p) => (p[1] = clamp(p[1] + rnd(-8, 8), 8, 90)));
    D.gpu.forEach((p) => (p[1] = clamp(p[1] + rnd(-3, 3), 8, 60)));
    D.markets.forEach((m) => (m[1] = clamp(m[1] + rnd(-0.12, 0.12), -3, 3)));
    if (!think.on) {
      D.think.depth = Math.round(clamp(D.think.depth + rnd(-2, 2), 84, 97));
      D.think.cycles += Math.round(rnd(0, 6));
      D.tokens.rate = clamp(D.tokens.rate + rnd(-14, 14), 300, 520);
      D.tokens.eff = clamp(D.tokens.eff + rnd(-0.2, 0.2), 94, 99.5);
    }
    walk(H.ram, D.ram[0] / D.ram[1], 0.03);
    walk(H.vram, D.vram[0] / D.vram[1], 0.03);
    walk(H.thr, D.cpu / 100, 0.18);
    walk(H.act, 0.4, 0.4);
    walk(H.tok, st.speaking ? 0.8 : 0.45, 0.3);
    const last = cndl[cndl.length - 1].c;
    const c = clamp(last + rnd(-6, 7), 12, 90);
    cndl.push({ o: last, c, h: Math.max(last, c) + rnd(0, 4), l: Math.min(last, c) - rnd(0, 4) });
    cndl.shift();
    render();
    drawCharts();
  }

  // ---------- onda de voz / nível ----------
  function pushLevel() {
    let v: number;
    if (st.speaking) {
      const real = opts.getLevel();
      v = real ?? 0.2 + 0.5 * Math.abs(Math.sin(perf * 0.02) * Math.sin(perf * 0.0071 + 1));
    } else if (st.listening) {
      v = 0.06 + 0.22 * Math.abs(Math.sin(perf * 0.006)) * Math.random();
    } else {
      v = 0.012 + Math.random() * 0.02;
    }
    hist.push(v);
    while (hist.length > 400) hist.shift();
    lvl += (Math.max(st.speaking ? v : 0, st.listening ? 0.2 : 0) - lvl) * 0.25;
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
  let ay = 0;
  function drawNet() {
    const c = $<HTMLCanvasElement>('#net');
    const [x, w, h, d] = fit(c);
    const R = Math.min(w, h) * 0.34;
    const cx = w / 2;
    const cy = h / 2;
    if (!reduce) ay += 0.0028 + lvl * 0.01;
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
      x.strokeStyle = `rgba(110,200,255,${al})`;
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
        const pulse = 0.6 + 0.4 * Math.sin(perf * 0.003 * n.s + n.ph);
        const r = (2 + 2.2 * dep) * d * (1 + lvl * 0.9 * pulse);
        x.globalAlpha = dep * (0.55 + 0.45 * pulse);
        x.fillStyle = n.col;
        x.shadowColor = n.col;
        x.shadowBlur = (6 + lvl * 14) * d;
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
  }

  function drawThink() {
    const ms = think.on ? perf - think.t0 : D.think.last;
    txt('#tt', `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}.${pad(Math.floor(ms / 10) % 100)}s`);
  }

  // ---------- avatar 3D central ----------
  let avatar: MachinaAvatarHandle | null = null;
  const mechaEl = $('#mecha');
  if (mechaEl) {
    avatar = createMachinaAvatar(mechaEl, {
      followMouse: true,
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
    if (target?.closest('#modeChip')) opts.onAction('settings');
  };
  root.addEventListener('click', onClick);

  const resizeObs = new ResizeObserver(() => {
    drawCharts();
    axis();
  });
  resizeObs.observe(root);

  // ---------- init ----------
  encCode();
  calendar();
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
        D.think.last = perf - think.t0;
        D.think.latency = D.think.last;
        D.think.cycles += Math.round(D.think.last / 12);
      }
      voiceChip();
      syncAvatar();
      render();
    },
    setTelemetry(telemetry) {
      realTokens = telemetry.totalTokens ?? null;
      hw = telemetry.hw ?? null;
      render();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearInterval(t));
      resizeObs.disconnect();
      root.removeEventListener('click', onClick);
      avatar?.dispose();
      avatar = null;
    },
  };
}
