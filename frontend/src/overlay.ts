// Janela do avatar flutuante (Tauri, janela "avatar"). Entrada própria do Vite:
// os imports abaixo são empacotados, ao contrário do antigo overlay.html em
// src-tauri, cujos imports soltos ("@tauri-apps/api/...") não resolvem no navegador.
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createMachinaAvatar, type MachinaAvatarHandle } from './lib/machinaAvatar';

const container = document.getElementById('avatar-container') as HTMLElement;
const stage = document.getElementById('avatar-stage') as HTMLElement;
const indicator = document.getElementById('listening-indicator') as HTMLElement;

let apiBase = 'http://127.0.0.1:5701';
let avatar: MachinaAvatarHandle | null = null;
let listening = false;

const setListeningUi = (on: boolean) => {
  listening = on;
  indicator.classList.toggle('active', on);
  avatar?.setListening(on);
};

// ---- avatar 3D (com fallback simples se o modelo não carregar) -------------
function showFallback() {
  if (stage.querySelector('canvas.fallback')) return;
  stage.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.className = 'fallback';
  canvas.style.cssText = 'width:100%;height:100%;display:block';
  stage.appendChild(canvas);
  const draw = () => {
    requestAnimationFrame(draw);
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const size = Math.min(cx, cy) * 0.7;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (listening) {
      const g = ctx.createRadialGradient(cx, cy, size * 0.3, cx, cy, size * 1.2);
      g.addColorStop(0, 'rgba(81,197,253,.3)');
      g.addColorStop(1, 'rgba(81,197,253,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.beginPath();
    ctx.arc(cx, cy, size, 0, Math.PI * 2);
    ctx.strokeStyle = listening ? 'rgba(81,197,253,.9)' : 'rgba(255,255,255,.25)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = listening ? '#51c5fd' : 'rgba(255,255,255,.5)';
    for (const dx of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + dx * size * 0.35, cy - size * 0.15, size * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  draw();
}

try {
  avatar = createMachinaAvatar(stage, {
    followMouse: true,
    onError: (error) => {
      console.error('[Machina Avatar] modelo 3D não carregou:', error);
      showFallback();
    },
  });
} catch (error) {
  console.error('[Machina Avatar] three.js indisponível:', error);
  showFallback();
}

// ---- estado vindo do servidor ----------------------------------------------
async function pollState() {
  try {
    const r = await fetch(`${apiBase}/v1/avatar/state`);
    if (!r.ok) return;
    const data = (await r.json()) as { active?: boolean; listening?: boolean };
    avatar?.setActive(Boolean(data.active));
    setListeningUi(Boolean(data.listening));
  } catch {
    // servidor fora do ar: não mexe no estado atual
  }
}

async function init() {
  try {
    const base = await invoke<string>('get_api_base');
    if (base) apiBase = base.replace(/\/+$/, '');
  } catch {
    // fora do Tauri ou comando indisponível: usa o padrão
  }
  void pollState();
  window.setInterval(() => void pollState(), 1500);
}
void init();

void listen<boolean>('avatar:active', (e) => avatar?.setActive(Boolean(e.payload)));
void listen<boolean>('avatar:listening', (e) => setListeningUi(Boolean(e.payload)));
void listen<boolean>('avatar:minimized', (e) => {
  container.style.opacity = e.payload ? '0.5' : '1';
});

// ---- arrastar pela janela inteira; clique sem mover alterna a escuta ---------
const DRAG_THRESHOLD = 4;
let down = false;
let dragging = false;
let manual = false;
let startX = 0;
let startY = 0;
let lastX = 0;
let lastY = 0;

container.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  down = true;
  dragging = false;
  startX = lastX = e.clientX;
  startY = lastY = e.clientY;
});

container.addEventListener('pointermove', async (e) => {
  if (!down) return;
  if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
  if (!dragging) {
    dragging = true;
    container.classList.add('dragging');
    if (!manual) {
      try {
        // arrasto nativo do sistema: segue o mouse por todo o desktop e entre monitores
        await getCurrentWindow().startDragging();
        down = false;
        container.classList.remove('dragging');
        return;
      } catch (err) {
        console.warn('[Machina Avatar] startDragging indisponível, usando arrasto manual:', err);
        manual = true;
      }
    }
  }
  if (manual) {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    try {
      await invoke('set_avatar_position', { dx, dy });
    } catch (err) {
      console.warn('[Machina Avatar] falha ao mover a janela:', err);
    }
  }
});

window.addEventListener('pointerup', async () => {
  if (!down) return;
  const wasDrag = dragging;
  down = false;
  dragging = false;
  container.classList.remove('dragging');
  if (wasDrag) return;
  try {
    const state = (await fetch(`${apiBase}/v1/avatar/state`).then((r) => r.json())) as { listening?: boolean };
    await fetch(`${apiBase}/v1/avatar/listening`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !(state?.listening ?? false) }),
    });
    void pollState();
  } catch (err) {
    console.warn('[Machina Avatar] falha ao alternar a escuta:', err);
  }
});

// clique direito esconde o avatar. O modo ao vivo continua ouvindo se
// "Continuar ouvindo ao esconder" estiver marcado no menu da bandeja.
container.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  void invoke('hide_avatar_window').catch((err) =>
    console.warn('[Machina Avatar] falha ao esconder:', err),
  );
});
