// Janela do avatar flutuante (Tauri, janela "avatar"). Entrada própria do Vite:
// os imports abaixo são empacotados, ao contrário do antigo overlay.html em
// src-tauri, cujos imports soltos ("@tauri-apps/api/...") não resolvem no navegador.
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { fetchAvatarState, initApiBase, setAvatarFlag, type AvatarState } from './lib/api';
import { createMachinaAvatar, type MachinaAvatarHandle } from './lib/machinaAvatar';
import { getServerSpeechLevel } from './lib/serverSpeech';

const container = document.getElementById('avatar-container') as HTMLElement;
const stage = document.getElementById('avatar-stage') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;
const muteButton = document.getElementById('mute') as HTMLButtonElement;
const closeButton = document.getElementById('close') as HTMLButtonElement;

let avatar: MachinaAvatarHandle | null = null;
let listening = false;
let wasLive = false;
let muted = false;

const hide = () =>
  void invoke('hide_avatar_window').catch((err) =>
    console.warn('[Machina Avatar] falha ao esconder:', err),
  );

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
    getSpeechLevel: getServerSpeechLevel,
    speechGlow: 0.6, // sobre a área de trabalho, o brilho cheio incomoda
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
function show(state: AvatarState) {
  muted = state.muted;
  listening = state.listening && !muted;
  avatar?.setActive(state.active);
  avatar?.setListening(listening);
  muteButton.setAttribute('aria-pressed', String(muted));
  const muteLabel = muted ? 'Voltar a ouvir' : 'Mutar microfone';
  muteButton.title = muteLabel;
  muteButton.setAttribute('aria-label', muteLabel);

  const [kind, text] = state.voice_error
    ? ['error', state.voice_error]
    : muted
      ? ['muted', 'Mudo']
      : state.active
        ? ['active', state.speech ? 'Falando...' : 'Pensando...']
        : listening
          ? ['listening', 'Ouvindo...']
          : ['starting', 'Iniciando...'];
  status.dataset.kind = kind;
  const label = status.querySelector('span') as HTMLElement;
  if (label.textContent !== text) label.textContent = text;

  // Desligado por fora (bandeja, dashboard ou servidor reiniciado): some da tela.
  if (wasLive && !state.live) hide();
  wasLive = state.live;
}

async function pollState() {
  try {
    show(await fetchAvatarState());
  } catch {
    // servidor fora do ar: não mexe no estado atual
  }
}

void initApiBase().then(() => {
  void pollState();
  window.setInterval(() => void pollState(), 400);
});

async function toggleMute() {
  try {
    show(await setAvatarFlag('muted', !muted));
  } catch (err) {
    console.warn('[Machina Avatar] falha ao mutar:', err);
  }
}

// ---- botões ------------------------------------------------------------------
for (const button of [muteButton, closeButton]) {
  // não deixa o clique no botão virar arrasto nem clique no avatar
  button.addEventListener('pointerdown', (e) => e.stopPropagation());
}
muteButton.addEventListener('click', () => void toggleMute());
closeButton.addEventListener('click', hide);

// ---- arrastar pela janela inteira; clique sem mover liga/desliga o mudo --------
const DRAG_THRESHOLD = 4;
let down: { x: number; y: number } | null = null;

container.addEventListener('pointerdown', (e) => {
  if (e.button === 0) down = { x: e.clientX, y: e.clientY };
});

container.addEventListener('pointermove', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) < DRAG_THRESHOLD) return;
  down = null;
  // arrasto nativo do sistema: segue o mouse por todo o desktop e entre monitores
  getCurrentWindow()
    .startDragging()
    .catch((err) => console.warn('[Machina Avatar] falha ao arrastar:', err));
});

container.addEventListener('pointerup', () => {
  if (!down) return;
  down = null;
  void toggleMute();
});

// clique direito também desliga o avatar
container.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  hide();
});
