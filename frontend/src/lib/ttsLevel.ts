// Analisador de áudio do TTS: dá ao HUD a amplitude real da fala (onda de voz e
// pulso do núcleo). Só liga o analisador se o AudioContext já estiver rodando;
// caso contrário o áudio toca normalmente, sem passar pelo grafo (nunca muta).

let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let active: HTMLAudioElement | null = null;
let buf: Uint8Array<ArrayBuffer> | null = null;

function createContext(): void {
  if (ctx || typeof window === 'undefined') return;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    ctx = new Ctor();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.4;
    analyser.connect(ctx.destination);
    buf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    void ctx.resume().catch(() => {});
  } catch {
    ctx = null;
    analyser = null;
  }
}

// Navegadores só liberam áudio após um gesto do usuário.
if (typeof window !== 'undefined') {
  const prime = () => {
    createContext();
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
  };
  window.addEventListener('pointerdown', prime, { passive: true });
  window.addEventListener('keydown', prime, { passive: true });
}

/** Liga o elemento de áudio do TTS ao analisador (no-op se o contexto não estiver pronto). */
export function attachTtsAnalyser(el: HTMLAudioElement): void {
  if (!ctx || !analyser || ctx.state !== 'running') return;
  try {
    ctx.createMediaElementSource(el).connect(analyser);
    active = el;
    el.addEventListener('ended', () => {
      if (active === el) active = null;
    });
  } catch {
    active = null;
  }
}

/** Amplitude 0..1 da fala em reprodução, ou null se não há analisador ativo. */
export function getTtsLevel(): number | null {
  if (!analyser || !buf || !active || active.paused || active.ended) return null;
  analyser.getByteTimeDomainData(buf);
  let peak = 0;
  for (let i = buf.length - 480; i < buf.length; i++) {
    const v = Math.abs(buf[i] - 128) / 128;
    if (v > peak) peak = v;
  }
  return peak;
}
