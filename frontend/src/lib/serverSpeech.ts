// Ritmo da fala do modo ao vivo, que toca fora do navegador: o servidor manda o
// volume da fala inteira e a tela o percorre no mesmo tempo do áudio.
export interface ServerSpeech {
  age_ms: number;
  step_ms: number;
  levels: number[];
}

let speech: (ServerSpeech & { start: number }) | null = null;

/** Chame a cada leitura do estado do avatar. */
export function syncServerSpeech(next: ServerSpeech | null | undefined): void {
  speech = next ? { ...next, start: performance.now() - next.age_ms } : null;
}

/** Volume 0..1 neste instante, ou null se nada está sendo falado. */
export function getServerSpeechLevel(): number | null {
  if (!speech) return null;
  return speech.levels[Math.floor((performance.now() - speech.start) / speech.step_ms)] ?? null;
}
