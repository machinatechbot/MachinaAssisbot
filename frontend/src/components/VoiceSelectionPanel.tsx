import { useEffect, useState } from 'react';
import { useAppStore } from '../lib/store';
import { fetchTtsHealth, synthesizeSpeech } from '../lib/api';

interface Voice {
  id: string;
  name: string;
}

// Kokoro voice IDs use a "{lang}{gender}_name" prefix; "p" is Brazilian
// Portuguese, so pm_* are male and pf_* female pt-BR voices.
const PT_BR_VOICES: Voice[] = [
  { id: 'pm_alex', name: 'Alex (masculino)' },
  { id: 'pm_fable', name: 'Fable (masculino)' },
  { id: 'pm_santa', name: 'Santa (masculino)' },
  { id: 'pf_amelia', name: 'Amélia (feminino)' },
  { id: 'pf_dora', name: 'Dora (feminino)' },
  { id: 'pf_sky', name: 'Sky (feminino)' },
];

const DEFAULT_PT_BR_VOICE = PT_BR_VOICES[0].id;

export function VoiceSelectionPanel() {
  const voiceId = useAppStore((s) => s.settings.voiceId);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [health, setHealth] = useState<{ available: boolean; backend?: string; reason?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = voiceId || DEFAULT_PT_BR_VOICE;

  useEffect(() => {
    let cancelled = false;
    fetchTtsHealth()
      .then((h) => {
        if (!cancelled) setHealth(h);
      })
      .catch(() => {
        if (!cancelled) setHealth({ available: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const testVoice = async () => {
    setTesting(true);
    setError(null);
    let url: string | null = null;
    try {
      const blob = await synthesizeSpeech('Olá, eu sou o Machina. É assim que eu vou falar com você.', { voiceId: selected });
      url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url as string);
      await audio.play();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao sintetizar amostra');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs uppercase tracking-wide opacity-70">
          Voz do Machina (PT-BR)
        </span>
        <select
          value={selected}
          onChange={(e) => updateSettings({ voiceId: e.target.value })}
          className="w-full rounded border border-gray-300 bg-transparent px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500"
        >
          {PT_BR_VOICES.map((voice) => (
            <option key={voice.id} value={voice.id}>
              {voice.name}
            </option>
          ))}
        </select>
      </label>

      <div className="flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={testVoice}
          disabled={testing || health?.available === false}
          className="rounded border border-cyan-500/60 px-2 py-1 text-cyan-300 disabled:opacity-40"
        >
          {testing ? 'Sintetizando…' : 'Testar voz'}
        </button>
        <span className="opacity-70">
          {health === null
            ? 'verificando TTS…'
            : health.available
              ? `backend: ${health.backend ?? 'desconhecido'}`
              : `TTS indisponível: ${health.reason ?? 'sem backend'}`}
        </span>
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}