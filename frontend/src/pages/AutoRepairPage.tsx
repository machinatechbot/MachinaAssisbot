import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, Stethoscope } from 'lucide-react';
import { checkHealth, isTauri, resetInferenceSource } from '../lib/api';

type HealthStatus = 'checking' | 'healthy' | 'offline';

export function AutoRepairPage() {
  const [health, setHealth] = useState<HealthStatus>('checking');
  const [repairing, setRepairing] = useState(false);
  const [message, setMessage] = useState('');

  const runDiagnostic = useCallback(async () => {
    setHealth('checking');
    setMessage('');
    try {
      setHealth(await checkHealth() ? 'healthy' : 'offline');
    } catch {
      setHealth('offline');
    }
  }, []);

  useEffect(() => {
    void runDiagnostic();
  }, [runDiagnostic]);

  const runRecovery = async () => {
    if (!isTauri()) {
      setMessage('A recuperação nativa está disponível somente no aplicativo Tauri.');
      return;
    }
    // No app, o plugin de diálogos do Tauri torna window.confirm assíncrono.
    if (!(await window.confirm('Reiniciar a configuração de inferência do Machina?'))) return;

    setRepairing(true);
    setMessage('');
    try {
      await resetInferenceSource();
      setMessage('Configuração de inferência reiniciada. Abra o setup novamente.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao reiniciar a configuração.');
    } finally {
      setRepairing(false);
    }
  };

  const healthColor = health === 'healthy'
    ? 'var(--hud-success)'
    : health === 'offline'
      ? 'var(--hud-danger)'
      : 'var(--hud-warning)';

  return (
    <div className="flex-1 overflow-y-auto px-6 py-10">
      <div className="mx-auto max-w-4xl">
        <header className="mb-7">
          <p className="hud-label">MACHINA // RECOVERY PROTOCOL</p>
          <h1 className="mt-2 text-2xl font-semibold" style={{ color: 'var(--hud-text)' }}>
            Auto-reparo
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--hud-text-dim)' }}>
            Diagnóstico seguro do servidor e recuperação da configuração de inferência.
          </p>
        </header>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="hud-panel p-5">
            <div className="flex items-center gap-3">
              <Stethoscope size={20} style={{ color: 'var(--hud-accent)' }} />
              <div>
                <h2 className="text-sm font-semibold" style={{ color: 'var(--hud-text)' }}>
                  Diagnóstico do servidor
                </h2>
                <p className="text-xs" style={{ color: 'var(--hud-text-dim)' }}>
                  Verifica se o servidor do Machina responde.
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center gap-2 text-sm">
              {health === 'checking'
                ? <Loader2 size={16} className="animate-spin" />
                : health === 'healthy'
                  ? <CheckCircle2 size={16} style={{ color: healthColor }} />
                  : <AlertTriangle size={16} style={{ color: healthColor }} />}
              <span style={{ color: healthColor }}>
                {health === 'checking'
                  ? 'Verificando...'
                  : health === 'healthy'
                    ? 'Servidor saudável'
                    : 'Servidor indisponível'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void runDiagnostic()}
              className="mt-5 rounded-lg border px-3 py-2 text-xs cursor-pointer"
              style={{ borderColor: 'var(--hud-border)', color: 'var(--hud-text)' }}
            >
              Executar diagnóstico novamente
            </button>
          </section>

          <section className="hud-panel p-5">
            <div className="flex items-center gap-3">
              <RotateCcw size={20} style={{ color: 'var(--hud-warning)' }} />
              <div>
                <h2 className="text-sm font-semibold" style={{ color: 'var(--hud-text)' }}>
                  Recuperação nativa
                </h2>
                <p className="text-xs" style={{ color: 'var(--hud-text-dim)' }}>
                  Reinicia somente a configuração de inferência no Tauri.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void runRecovery()}
              disabled={repairing || !isTauri()}
              className="mt-5 rounded-lg px-3 py-2 text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              style={{ background: 'var(--hud-accent)', color: 'var(--hud-text-inverse)' }}
            >
              {repairing ? 'Reiniciando...' : 'Reiniciar configuração'}
            </button>
            {!isTauri() && (
              <p className="mt-3 text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>
                Disponível no build Tauri/Rust.
              </p>
            )}
          </section>
        </div>

        {message && (
          <div
            role="status"
            className="mt-4 rounded-lg border p-3 text-sm"
            style={{ borderColor: 'var(--hud-border)', color: 'var(--hud-text-dim)' }}
          >
            {message}
          </div>
        )}
      </div>
    </div>
  );
}
