/**
 * Web Audio graph that routes TTS playback through an AnalyserNode so the
 * dashboard can visualise the real voice level (waveform + core pulse).
 *
 * Native Web Audio API: no third-party framework. The graph is lazy (created
 * on first `speak()`, i.e. a user gesture, satisfying the browser autoplay
 * policy). `createMediaElementSource` can only be called once per element,
 * so each audio element created by the TTS store gets a fresh source node
 * spliced into this shared analyser.
 */
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let source: MediaElementAudioSourceNode | null = null;

function ensureGraph(): AnalyserNode | null {
  if (analyser) return analyser;
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.55;
  // ponytail: analyser drives destination directly; volume unchanged vs plain
  // <audio>. Upgrade path: GainNode for per-utterance loudness control.
  analyser.connect(ctx.destination);
  return analyser;
}

function attachSource(element: HTMLAudioElement): void {
  if (!ensureGraph()) return;
  if (source) {
    try {
      source.disconnect();
    } catch {
      // Source already detached (context close); safe to re-splice.
    }
  }
  source = ctx!.createMediaElementSource(element);
  source.connect(analyser!);
}

/** Splice a TTS audio element into the analyser graph. No-op without Web Audio. */
export function connectTtsAudio(element: HTMLAudioElement): void {
  attachSource(element);
}

export function getTtsAnalyser(): AnalyserNode | null {
  return analyser;
}

function detachSource(): void {
  if (source) {
    try {
      source.disconnect();
    } catch {
      // context already closed
    }
    source = null;
  }
}

/** Call from the TTS store teardown; keeps the next utterance re-spliceable. */
export function detachTtsAudio(): void {
  detachSource();
}

/** Resume the context after a user gesture (autoplay policy). */
export function ensureTtsAudioContext(): void {
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

/**
 * RMS level of the current analyser buffer, 0..1. Returns 0 when no audio
 * graph exists yet (before the first `speak()`) so callers can fall back to
 * a demo animation.
 */
export function getTtsAudioLevel(): number {
  if (!analyser) return 0;
  const buffer = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const v = (buffer[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / buffer.length) * 2.5);
}

/**
 * Per-bar waveform levels (0..100) derived from the analyser frequency data.
 * Returns null when there is no audio graph (callers keep their DEMO bars).
 */
export function getTtsWaveformBars(bars: number): number[] | null {
  if (!analyser) return null;
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(data);
  // Low-mid bins carry the voice; skip the top (near-silent) third.
  const usable = Math.floor(data.length * 0.66);
  const step = Math.max(1, Math.floor(usable / bars));
  const out: number[] = new Array(bars);
  for (let i = 0; i < bars; i++) {
    let peak = 0;
    for (let j = i * step; j < (i + 1) * step && j < usable; j++) {
      peak = Math.max(peak, data[j]);
    }
    out[i] = Math.min(100, Math.round((peak / 255) * 100));
  }
  return out;
}
