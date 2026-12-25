import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Palette,
  Globe,
  Cpu,
  Database,
  Info,
  Check,
  Sun,
  Moon,
  Monitor,
  Download,
  Upload,
  Trash2,
  Mic,
  Key,
  Search,
  Brain,
  RefreshCw,
  Shield,
  AlertCircle,
  List,
} from 'lucide-react';
import { useAppStore, type ThemeMode } from '../lib/store';
import { VoiceSelectionPanel } from '../components/VoiceSelectionPanel';
import { deviceTimeZone, listTimeZones, resolveTimeZone, utcOffsetLabel } from '../lib/timezone';
import {
  checkHealth,
  fetchSpeechHealth,
  fetchTtsHealth,
  getMemoryStats,
  getInferenceSource,
  setInferenceSource,
  getCloudKeyStatus,
  saveCloudKey,
  fetchToolCredentialStatus,
  saveToolCredentials,
  deleteToolCredential,
  resetPermissions,
  fetchPermissionMemory,
  apiFetch,
  isTauri,
  type InferenceSource,
  type MemoryStats,
} from '../lib/api';

const CLOUD_KEY_STATUS_CHANGED = 'openjarvis-cloud-key-status-changed';

function OllamaModelList() {
  const [models, setModels] = useState<Array<{ name: string; size: number }>>([]);
  useEffect(() => {
    fetch('http://localhost:11434/api/tags')
      .then(r => r.json())
      .then(data => setModels((data.models || []).map((m: any) => ({ name: m.name, size: m.size }))))
      .catch(() => setModels([]));
  }, []);
  if (models.length === 0) return <span className="text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>Nenhum modelo carregado</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {models.map(m => (
        <span key={m.name} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px]"
          style={{ background: 'var(--hud-bg-tertiary)', color: 'var(--hud-text)' }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--hud-success)', display: 'inline-block' }} />
          {m.name} ({(m.size / 1e9).toFixed(1)} GB)
        </span>
      ))}
    </div>
  );
}

function ApiKeyInput({
  keyName,
  placeholder,
  toolName,
  serverOnly = false,
}: {
  keyName: string;
  placeholder: string;
  toolName?: string;
  /** Guarda no servidor mesmo no app, para valer com o servidor aberto pelo Machina.bat. */
  serverOnly?: boolean;
}) {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [error, setError] = useState('');
  const desktopKeyStorage = isTauri() && !serverOnly;
  const serverToolStorage = !desktopKeyStorage && !!toolName;
  const canManage = desktopKeyStorage || serverToolStorage;

  const refresh = useCallback(async () => {
    if (!canManage) {
      setHasKey(false);
      return;
    }
    try {
      const status = desktopKeyStorage
        ? await getCloudKeyStatus()
        : await fetchToolCredentialStatus(toolName!);
      setHasKey(!!status[keyName]);
    } catch {
      setHasKey(false);
    }
  }, [canManage, desktopKeyStorage, keyName, toolName]);

  useEffect(() => {
    void refresh();
    window.addEventListener(CLOUD_KEY_STATUS_CHANGED, refresh);
    return () => window.removeEventListener(CLOUD_KEY_STATUS_CHANGED, refresh);
  }, [refresh]);

  const save = async (v: string) => {
    const next = v.trim();
    if (!next) return;
    setError('');
    try {
      if (desktopKeyStorage) {
        await saveCloudKey(keyName, next);
      } else if (toolName) {
        await saveToolCredentials(toolName, { [keyName]: next });
      } else {
        return;
      }
      setValue('');
      setHasKey(true);
      setSaved(true);
      window.dispatchEvent(new Event(CLOUD_KEY_STATUS_CHANGED));
      setTimeout(() => setSaved(false), 2000);
    } catch (e: any) {
      setError(e?.message || 'Não consegui salvar a chave de API');
    }
  };

  const remove = async () => {
    setError('');
    try {
      if (desktopKeyStorage) {
        await saveCloudKey(keyName, '');
      } else if (toolName) {
        await deleteToolCredential(toolName, keyName);
      } else {
        return;
      }
      setValue('');
      setHasKey(false);
      setSaved(true);
      window.dispatchEvent(new Event(CLOUD_KEY_STATUS_CHANGED));
      setTimeout(() => setSaved(false), 2000);
    } catch (e: any) {
      setError(e?.message || 'Não consegui remover a chave de API');
    }
  };

  return (
    <div className="flex items-center gap-2">
      <input
        type="password"
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={() => { if (value.trim()) void save(value); }}
        placeholder={hasKey ? (desktopKeyStorage ? 'Salva no cofre seguro' : 'Salva no servidor local') : placeholder}
        disabled={!canManage}
        className="w-48 px-2 py-1 rounded text-xs"
        style={{ background: 'var(--hud-bg)', border: '1px solid var(--hud-border)', color: 'var(--hud-text)' }} />
      {hasKey && (
        <button
          onClick={() => void remove()}
          className="px-2 py-1 rounded text-[10px] cursor-pointer"
          style={{ color: 'var(--hud-danger)', border: '1px solid var(--hud-danger)' }}
        >
          Remover
        </button>
      )}
      {saved && <span className="text-[10px]" style={{ color: 'var(--hud-success)' }}>Salvo</span>}
      {error && <span className="text-[10px]" style={{ color: 'var(--hud-danger)' }}>{error}</span>}
    </div>
  );
}

function CloudProviderStatus({ label, keyName }: { label: string; keyName: string }) {
  const [hasKey, setHasKey] = useState(false);
  const desktopKeyStorage = isTauri();

  const refresh = useCallback(async () => {
    if (!desktopKeyStorage) {
      setHasKey(false);
      return;
    }
    try {
      const status = await getCloudKeyStatus();
      setHasKey(!!status[keyName]);
    } catch {
      setHasKey(false);
    }
  }, [desktopKeyStorage, keyName]);

  useEffect(() => {
    void refresh();
    window.addEventListener(CLOUD_KEY_STATUS_CHANGED, refresh);
    return () => window.removeEventListener(CLOUD_KEY_STATUS_CHANGED, refresh);
  }, [refresh]);

  return (
    <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--hud-text-dim)' }}>
      <span style={{
        width: 6, height: 6, borderRadius: '50%', display: 'inline-block',
        background: hasKey ? 'var(--hud-success)' : 'var(--hud-text-tertiary)',
      }} />
      {label}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      className="rounded-xl p-5"
      style={{ background: 'var(--hud-surface)', border: '1px solid var(--hud-border)' }}
    >
      <h3 className="text-sm font-semibold mb-4" style={{ color: 'var(--hud-text)' }}>
        {title}
      </h3>
      {children}
    </div>
  );
}

function SettingRow({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-3" style={{ borderBottom: '1px solid var(--hud-border-subtle)' }}>
      <div className="min-w-0">
        <div className="text-sm" style={{ color: 'var(--hud-text)' }}>{label}</div>
        {description && (
          <div className="text-xs mt-0.5 break-words" style={{ color: 'var(--hud-text-tertiary)' }}>{description}</div>
        )}
      </div>
      <div>{children}</div>
    </div>
  );
}

type MemoryStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; stats: MemoryStats }
  | { kind: 'error'; message: string };

export function MemoryStatusRow({
  status,
  onRetry,
}: {
  status: MemoryStatus;
  onRetry: () => void;
}) {
  const stats = status.kind === 'ready' ? status.stats : null;
  const description = status.kind === 'error'
    ? status.message
    : status.kind === 'loading'
      ? 'Verificando a memória...'
      : stats?.backend === 'none'
        ? 'A memória não está configurada'
        : `${stats?.backend}: ${stats?.entries} registros`;
  const label = status.kind === 'loading'
    ? 'Verificando...'
    : stats?.backend === 'none'
      ? 'Não configurada'
      : stats
        ? `${stats.entries} registros`
        : 'Indisponível';

  return (
    <SettingRow label="Estado da memória" description={description}>
      <div className="flex items-center gap-2">
        <Brain size={14} style={{ color: stats && stats.backend !== 'none' ? 'var(--hud-accent)' : 'var(--hud-text-tertiary)' }} />
        <span className="text-xs whitespace-nowrap" style={{ color: 'var(--hud-text-secondary)' }}>
          {label}
        </span>
        {status.kind === 'error' && (
          <button
            type="button"
            onClick={onRetry}
            className="text-xs underline cursor-pointer whitespace-nowrap"
            style={{ color: 'var(--hud-accent)' }}
          >
            Tentar de novo
          </button>
        )}
      </div>
    </SettingRow>
  );
}

const themeOptions: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const timeZones = useMemo(listTimeZones, []);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const conversations = useAppStore((s) => s.conversations);
  const serverInfo = useAppStore((s) => s.serverInfo);
  const [healthy, setHealthy] = useState<boolean | null>(null);
  const [speechBackendAvailable, setSpeechBackendAvailable] = useState<boolean | null>(null);
  const [ttsBackend, setTtsBackend] = useState<{ available: boolean; backend?: string; voice_id?: string } | null>(null);
  const [saved, setSaved] = useState(false);

  const [memoryStatus, setMemoryStatus] = useState<MemoryStatus>({ kind: 'loading' });
  const memoryRequestId = useRef(0);
  const [memoryEnabled, setMemoryEnabled] = useState(() => {
    try { return localStorage.getItem('openjarvis-memory-enabled') !== 'false'; } catch { return true; }
  });
  const [memoryBackend, setMemoryBackend] = useState(() => {
    try { return localStorage.getItem('openjarvis-memory-backend') || 'sqlite'; } catch { return 'sqlite'; }
  });
  const [memoryTopK, setMemoryTopK] = useState(() => {
    try { return parseInt(localStorage.getItem('openjarvis-memory-top-k') || '5'); } catch { return 5; }
  });
  const [memoryMinScore, setMemoryMinScore] = useState(() => {
    try { return parseFloat(localStorage.getItem('openjarvis-memory-min-score') || '0.1'); } catch { return 0.1; }
  });
  const [memoryMaxTokens, setMemoryMaxTokens] = useState(() => {
    try { return parseInt(localStorage.getItem('openjarvis-memory-max-tokens') || '2048'); } catch { return 2048; }
  });

  // Permissions
  const [pendingActions, setPendingActions] = useState<Array<{
    id: string;
    action_type: string;
    description: string;
    payload: Record<string, unknown>;
    permission_key: string;
    tier: string;
    status: string;
    created_at: string;
    expires_at: string;
  }>>([]);
  const [memoryRules, setMemoryRules] = useState<Array<{
    permission_key: string;
    decision: string;
    times_approved: number;
    times_denied: number;
    last_updated: string;
    notes: string;
  }>>([]);

  const fetchPendingActions = useCallback(async () => {
    try {
      const res = await apiFetch('/v1/approvals/pending');
      if (res.ok) {
        const data = await res.json();
        setPendingActions(data.actions || []);
      }
    } catch {
      setPendingActions([]);
    }
  }, []);

  const fetchMemoryRules = useCallback(async () => {
    try {
      const data = await fetchPermissionMemory();
      setMemoryRules(data || []);
    } catch {
      setMemoryRules([]);
    }
  }, []);

  const handleResetPermissions = useCallback(async () => {
    try {
      await resetPermissions();
      setPendingActions([]);
      setMemoryRules([]);
      showSaved();
    } catch (e: any) {
      console.error('Failed to reset permissions:', e);
    }
  }, []);

  const [srcKind, setSrcKind] = useState<InferenceSource['kind']>('ollama');
  const [customHost, setCustomHost] = useState('http://localhost:1234/v1');
  const [customModel, setCustomModel] = useState('');
  const [customEngine, setCustomEngine] = useState('lmstudio');
  const [customKey, setCustomKey] = useState('');
  const [ollamaModel, setOllamaModel] = useState<string>();
  const [modelsDir, setModelsDir] = useState('');
  const [srcMsg, setSrcMsg] = useState('');

  useEffect(() => {
    getInferenceSource().then((s) => {
      setSrcKind(s.kind);
      if (s.host) setCustomHost(s.host);
      if (s.kind === 'ollama') setOllamaModel(s.model);
      else if (s.model) setCustomModel(s.model);
      if (s.models_dir) setModelsDir(s.models_dir);
      if (s.engine) setCustomEngine(s.engine);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    fetchPendingActions();
    fetchMemoryRules();
  }, [fetchPendingActions, fetchMemoryRules]);

  useEffect(() => {
    fetchPendingActions();
    fetchMemoryRules();
  }, [fetchPendingActions, fetchMemoryRules]);

  const saveSource = useCallback(async () => {
    try {
      if (srcKind === 'custom') {
        await setInferenceSource({ kind: 'custom', host: customHost, model: customModel, engine: customEngine, apiKey: customKey || undefined, models_dir: modelsDir });
      } else {
        await setInferenceSource({ kind: 'ollama', model: ollamaModel, models_dir: modelsDir });
      }
      setSrcMsg('Salvo. Reinicie o app para aplicar.');
    } catch (e: any) {
      setSrcMsg(e?.message ?? 'Não consegui salvar.');
    }
  }, [srcKind, customHost, customModel, customEngine, customKey, ollamaModel, modelsDir]);

  const refreshMemoryStatus = useCallback(async () => {
    const requestId = ++memoryRequestId.current;
    setMemoryStatus({ kind: 'loading' });
    try {
      const stats = await getMemoryStats();
      if (requestId === memoryRequestId.current) {
        setMemoryStatus({ kind: 'ready', stats });
      }
    } catch (error) {
      if (requestId === memoryRequestId.current) {
        setMemoryStatus({
          kind: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }, []);

  useEffect(() => {
    void refreshMemoryStatus();
    const onFocus = () => { void refreshMemoryStatus(); };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      ++memoryRequestId.current;
    };
  }, [refreshMemoryStatus, settings.apiUrl]);

  useEffect(() => {
    checkHealth().then(setHealthy);
    fetchSpeechHealth()
      .then((h) => setSpeechBackendAvailable(h.available))
      .catch(() => setSpeechBackendAvailable(false));
    fetchTtsHealth()
      .then((h) => setTtsBackend(h))
      .catch(() => setTtsBackend({ available: false }));
  }, []);

  const showSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  const handleExport = () => {
    const data = localStorage.getItem('openjarvis-conversations') || '{}';
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openjarvis-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target?.result as string);
          if (data.version === 1) {
            localStorage.setItem('openjarvis-conversations', JSON.stringify(data));
            useAppStore.getState().loadConversations();
            showSaved();
          }
        } catch {}
      };
      reader.readAsText(file);
    };
    input.click();
  };

  const [confirmClear, setConfirmClear] = useState(false);
  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    localStorage.removeItem('openjarvis-conversations');
    useAppStore.getState().loadConversations();
    setConfirmClear(false);
    showSaved();
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-10">
      <div className="max-w-2xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-lg font-semibold" style={{ color: 'var(--hud-text)' }}>
              Configurações
            </h1>
            {saved && (
              <span className="flex items-center gap-1 text-xs px-2 py-1 rounded-full" style={{
                background: 'var(--hud-accent-subtle)',
                color: 'var(--hud-success)',
              }}>
                <Check size={12} /> Salvo
              </span>
            )}
          </div>
          <p className="text-sm mt-2 max-w-2xl" style={{ color: 'var(--hud-text-dim)' }}>
            Aparência, modelos, voz, memória, chaves e dados do Machina.
          </p>
        </header>

        <div className="flex flex-col gap-4">
          {/* Appearance */}
          <Section title="Aparência">
            <SettingRow label="Tema" description="Escolha a aparência do Machina">
              <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--hud-bg-secondary)' }}>
                {themeOptions.map((opt) => {
                  const isActive = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => { updateSettings({ theme: opt.value }); showSaved(); }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer"
                      style={{
                        background: isActive ? 'var(--hud-surface)' : 'transparent',
                        color: isActive ? 'var(--hud-text)' : 'var(--hud-text-tertiary)',
                        boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                      }}
                    >
                      <opt.icon size={14} />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </SettingRow>
            <SettingRow label="Tamanho da letra">
              <select
                value={settings.fontSize}
                onChange={(e) => { updateSettings({ fontSize: e.target.value as any }); showSaved(); }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer"
                style={{
                  background: 'var(--hud-bg-secondary)',
                  color: 'var(--hud-text)',
                  border: '1px solid var(--hud-border)',
                }}
              >
                <option value="small">Pequena</option>
                <option value="default">Padrão</option>
                <option value="large">Grande</option>
              </select>
            </SettingRow>
            <SettingRow
              label="Fuso horário"
              description={`As datas nas respostas usam este fuso. Agora: ${resolveTimeZone(settings.timeZone)} (${utcOffsetLabel(resolveTimeZone(settings.timeZone))})`}
            >
              <select
                aria-label="Fuso horário"
                value={settings.timeZone}
                onChange={(e) => { updateSettings({ timeZone: e.target.value }); showSaved(); }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer max-w-[14rem]"
                style={{
                  background: 'var(--hud-bg-secondary)',
                  color: 'var(--hud-text)',
                  border: '1px solid var(--hud-border)',
                }}
              >
                <option value="">Automático ({deviceTimeZone()})</option>
                {timeZones.map((zone) => (
                  <option key={zone} value={zone}>{zone}</option>
                ))}
              </select>
            </SettingRow>
          </Section>

          {/* Connection */}
          <Section title="Conexão">
            <SettingRow label="Estado do servidor" description={serverInfo ? `${serverInfo.engine} / ${serverInfo.model}` : 'Sem conexão'}>
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: healthy === true ? 'var(--hud-success)' : healthy === false ? 'var(--hud-danger)' : 'var(--hud-text-tertiary)' }}
                />
                <span className="text-xs" style={{ color: 'var(--hud-text-dim)' }}>
                  {healthy === true ? 'Conectado' : healthy === false ? 'Desconectado' : 'Verificando...'}
                </span>
              </div>
            </SettingRow>
            <SettingRow label="URL da API" description="Preencha se o servidor estiver em outra porta ou máquina">
              <input
                type="text"
                value={settings.apiUrl}
                onChange={(e) => { updateSettings({ apiUrl: e.target.value }); showSaved(); }}
                placeholder="http://localhost:5701"
                className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                style={{
                  background: 'var(--hud-bg-secondary)',
                  color: 'var(--hud-text)',
                  border: '1px solid var(--hud-border)',
                }}
              />
            </SettingRow>
            <SettingRow label="Chave de API" description="Só é preciso se o servidor foi iniciado com uma chave">
              <input
                type="password"
                value={settings.apiKey}
                onChange={(e) => { updateSettings({ apiKey: e.target.value }); showSaved(); }}
                placeholder="OPENJARVIS_API_KEY"
                autoComplete="off"
                className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                style={{
                  background: 'var(--hud-bg-secondary)',
                  color: 'var(--hud-text)',
                  border: '1px solid var(--hud-border)',
                }}
              />
            </SettingRow>
          </Section>

          {/* Voice */}
          <Section title="Voz">
            <SettingRow label="Voz do Machina" description="Escolha a voz usada nas respostas faladas (PT-BR)">
              <VoiceSelectionPanel />
            </SettingRow>
          </Section>

          {/* Inference source */}
          <Section title="Origem dos modelos">
            <SettingRow label="Origem" description="Onde os modelos rodam. Vale depois de reiniciar.">
              <select
                value={srcKind}
                onChange={(e) => { setSrcKind(e.target.value as InferenceSource['kind']); setSrcMsg(''); }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }}
              >
                <option value="ollama">Ollama local (padrão)</option>
                <option value="custom">Servidor compatível com OpenAI</option>
              </select>
            </SettingRow>
            {srcKind === 'ollama' && (
              <SettingRow label="Pasta dos modelos" description="Deixe vazio para usar a pasta padrão do Ollama">
                <input type="text" aria-label="Pasta dos modelos" value={modelsDir} onChange={(e) => { setModelsDir(e.target.value); setSrcMsg(''); }} placeholder="ex.: D:\ollama\models"
                  className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                  style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }} />
              </SettingRow>
            )}
            {srcKind === 'custom' && (
              <>
                <SettingRow label="URL do servidor" description="ex.: LM Studio: http://localhost:1234/v1">
                  <input type="text" value={customHost} onChange={(e) => { setCustomHost(e.target.value); setSrcMsg(''); }} placeholder="http://localhost:1234/v1"
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }} />
                </SettingRow>
                <SettingRow label="Modelo" description="Nome do modelo no seu servidor">
                  <input type="text" value={customModel} onChange={(e) => { setCustomModel(e.target.value); setSrcMsg(''); }} placeholder="qwen2.5-7b-instruct"
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }} />
                </SettingRow>
                <SettingRow label="Tipo de servidor" description="Motor compatível com OpenAI">
                  <select value={customEngine} onChange={(e) => { setCustomEngine(e.target.value); setSrcMsg(''); }}
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }}>
                    <option value="lmstudio">LM Studio</option>
                    <option value="vllm">vLLM</option>
                    <option value="sglang">SGLang</option>
                    <option value="llamacpp">llama.cpp</option>
                    <option value="mlx">MLX</option>
                  </select>
                </SettingRow>
                <SettingRow label="Chave de API (opcional)" description="Só se o servidor exigir">
                  <input type="password" value={customKey} onChange={(e) => { setCustomKey(e.target.value); setSrcMsg(''); }} placeholder="deixe vazio se não tiver"
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }} />
                </SettingRow>
              </>
            )}
            <SettingRow label="" description={srcMsg}>
              <button onClick={saveSource}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer"
                style={{ background: 'var(--hud-bg-tertiary)', color: 'var(--hud-text)', border: '1px solid var(--hud-border)' }}>
                Salvar origem dos modelos
              </button>
            </SettingRow>
          </Section>

          {/* Models */}
          <Section title="Modelos">
            <SettingRow label="Modelos locais (Ollama)" description="Modelos disponíveis neste computador">
              <OllamaModelList />
            </SettingRow>
            <div className="text-xs mt-2 px-1" style={{ color: 'var(--hud-text-tertiary)' }}>
              Rode <code className="px-1 py-0.5 rounded text-[11px]" style={{ background: 'var(--hud-bg-tertiary)' }}>ollama pull &lt;model-name&gt;</code> no terminal para baixar mais modelos
            </div>
            <SettingRow label="Provedores na nuvem" description="Ponto verde: chave de API configurada">
              <div className="flex flex-wrap gap-3">
                <CloudProviderStatus label="OpenAI" keyName="OPENAI_API_KEY" />
                <CloudProviderStatus label="Anthropic" keyName="ANTHROPIC_API_KEY" />
                <CloudProviderStatus label="Google" keyName="GEMINI_API_KEY" />
                <CloudProviderStatus label="OpenRouter" keyName="OPENROUTER_API_KEY" />
                <CloudProviderStatus label="Atlas Cloud" keyName="ATLASCLOUD_API_KEY" />
              </div>
            </SettingRow>
          </Section>

          {/* API Keys */}
          <Section title="Chaves de API">
            <SettingRow label="OpenAI" description="Modelos GPT">
              <ApiKeyInput keyName="OPENAI_API_KEY" placeholder="sk-..." />
            </SettingRow>
            <SettingRow label="Anthropic" description="Modelos Claude">
              <ApiKeyInput keyName="ANTHROPIC_API_KEY" placeholder="sk-ant-..." />
            </SettingRow>
            <SettingRow label="Google" description="Modelos Gemini">
              <ApiKeyInput keyName="GEMINI_API_KEY" placeholder="AI..." />
            </SettingRow>
            <SettingRow label="OpenRouter" description="Vários provedores em uma chave">
              <ApiKeyInput keyName="OPENROUTER_API_KEY" placeholder="sk-or-..." />
            </SettingRow>
            <SettingRow label="Atlas Cloud" description="Modelos pela Atlas Cloud">
              <ApiKeyInput keyName="ATLASCLOUD_API_KEY" placeholder="Chave de API da Atlas Cloud" />
            </SettingRow>
            <SettingRow label="9Router" description="Usado para criar e corrigir código. Vale depois de reiniciar o Machina.">
              <ApiKeyInput keyName="NINEROUTER_API_KEY" placeholder="sk-..." toolName="ninerouter" serverOnly />
            </SettingRow>
          </Section>

          {/* Tools */}
          <Section title="Ferramentas">
            <SettingRow label="Busca na web" description="Chave Tavily para a busca na web">
              <ApiKeyInput keyName="TAVILY_API_KEY" placeholder="tvly-..." toolName="web_search" />
            </SettingRow>
          </Section>

          {/* Permissions */}
          <Section title="Permissões">
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-medium mb-3" style={{ color: 'var(--hud-text)' }}>
                  Ações pendentes
                </h4>
                <p className="text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>
                  Ações esperando a sua aprovação.
                </p>
                {pendingActions.length === 0 && (
                  <p className="text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>
                    Nenhuma ação pendente.
                  </p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-border-subtle">
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>Tipo de ação</th>
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>Permissão</th>
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>Nível</th>
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingActions.map((action) => (
                        <tr
                          key={action.id}
                          className="border-b border-border-subtle hover:bg-bg-secondary"
                        >
                          <td className="px-4 py-2">{action.action_type}</td>
                          <td className="px-4 py-2">{action.permission_key}</td>
                          <td className="px-4 py-2">{action.tier}</td>
                          <td className="px-4 py-2">{action.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-medium mb-3" style={{ color: 'var(--hud-text)' }}>
                  Permissões lembradas
                </h4>
                <p className="text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>
                  Regras salvas para aprovar ou negar ações sozinho.
                </p>
                {memoryRules.length === 0 && (
                  <p className="text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>
                    Nenhuma regra salva.
                  </p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-border-subtle">
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>
                          Permissão
                        </th>
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>
                          Decisão
                        </th>
                        <th className="px-4 py-2 text-left" style={{ color: 'var(--hud-text)' }}>
                          Vezes
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {memoryRules.map((rule) => (
                        <tr
                          key={rule.permission_key}
                          className="border-b border-border-subtle hover:bg-bg-secondary"
                        >
                          <td className="px-4 py-2">{rule.permission_key}</td>
                          <td className="px-4 py-2">
                            {rule.decision === 'always_approve'
                              ? 'Sempre aprovar'
                              : 'Sempre negar'}
                          </td>
                          <td className="px-4 py-2">
                            {rule.times_approved} /
                            {rule.times_denied}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={handleResetPermissions}
                  className="flex-1 flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer"
                  style={{
                    background: 'var(--hud-danger)',
                    color: 'white',
                    border: '1px solid var(--hud-danger)',
                  }}
                >
                  <AlertCircle size={14} /> Zerar permissões
                </button>
                <button
                  onClick={() => window.open('/approvals', '_blank')}
                  className="flex-1 flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer"
                  style={{
                    background: 'var(--hud-bg-tertiary)',
                    color: 'var(--hud-text)',
                    border: '1px solid var(--hud-border)',
                  }}
                >
                  <List size={14} /> Ver detalhes
                </button>
              </div>
            </div>
          </Section>

          {/* Memory */}
          <Section title="Memória">
            <MemoryStatusRow status={memoryStatus} onRetry={() => { void refreshMemoryStatus(); }} />
            <SettingRow label="Usar a memória nas conversas" description="Inclui sozinho as lembranças relevantes nas conversas">
              <button
                onClick={() => {
                  const next = !memoryEnabled;
                  setMemoryEnabled(next);
                  try { localStorage.setItem('openjarvis-memory-enabled', String(next)); } catch {}
                  showSaved();
                }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: memoryEnabled ? 'var(--hud-accent)' : 'var(--hud-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: memoryEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Motor da memória" description="Motor de busca usado na memória">
              <select
                value={memoryBackend}
                onChange={(e) => {
                  setMemoryBackend(e.target.value);
                  try { localStorage.setItem('openjarvis-memory-backend', e.target.value); } catch {}
                  showSaved();
                }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer"
                style={{
                  background: 'var(--hud-bg-secondary)',
                  color: 'var(--hud-text)',
                  border: '1px solid var(--hud-border)',
                }}
              >
                <option value="sqlite">sqlite</option>
                <option value="faiss">faiss</option>
                <option value="bm25">bm25</option>
                <option value="colbert">colbert</option>
                <option value="hybrid">hybrid</option>
              </select>
            </SettingRow>
            <SettingRow label="Lembranças por mensagem" description={`${memoryTopK}`}>
              <input
                type="range"
                min="1"
                max="20"
                step="1"
                value={memoryTopK}
                onChange={(e) => {
                  const v = parseInt(e.target.value);
                  setMemoryTopK(v);
                  try { localStorage.setItem('openjarvis-memory-top-k', String(v)); } catch {}
                  showSaved();
                }}
                className="w-32 cursor-pointer accent-[var(--hud-accent)]"
              />
            </SettingRow>
            <SettingRow label="Relevância mínima" description={`${memoryMinScore}`}>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={memoryMinScore}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setMemoryMinScore(v);
                  try { localStorage.setItem('openjarvis-memory-min-score', String(v)); } catch {}
                  showSaved();
                }}
                className="w-32 cursor-pointer accent-[var(--hud-accent)]"
              />
            </SettingRow>
            <SettingRow label="Máximo de tokens de contexto" description={`${memoryMaxTokens}`}>
              <input
                type="range"
                min="256"
                max="8192"
                step="256"
                value={memoryMaxTokens}
                onChange={(e) => {
                  const v = parseInt(e.target.value);
                  setMemoryMaxTokens(v);
                  try { localStorage.setItem('openjarvis-memory-max-tokens', String(v)); } catch {}
                  showSaved();
                }}
                className="w-32 cursor-pointer accent-[var(--hud-accent)]"
              />
            </SettingRow>
          </Section>

          {/* Model defaults */}
          <Section title="Padrões do modelo">
            <SettingRow label="Temperatura" description={`${settings.temperature}`}>
              <input
                type="range"
                min="0"
                max="2"
                step="0.1"
                value={settings.temperature}
                onChange={(e) => { updateSettings({ temperature: parseFloat(e.target.value) }); showSaved(); }}
                className="w-32 cursor-pointer accent-[var(--hud-accent)]"
              />
            </SettingRow>
            <SettingRow label="Máximo de tokens" description={`${settings.maxTokens}`}>
              <input
                type="range"
                min="256"
                max="32768"
                step="256"
                value={settings.maxTokens}
                onChange={(e) => { updateSettings({ maxTokens: parseInt(e.target.value) }); showSaved(); }}
                className="w-32 cursor-pointer accent-[var(--hud-accent)]"
              />
            </SettingRow>
          </Section>

          {/* Speech */}
          <Section title="Voz">
            <SettingRow label="Fala para texto" description="Libera o microfone para ditar mensagens">
              <button
                onClick={() => { updateSettings({ speechEnabled: !settings.speechEnabled }); showSaved(); }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: settings.speechEnabled ? 'var(--hud-accent)' : 'var(--hud-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.speechEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Texto para fala" description="Mostra um botão para ouvir cada resposta">
              <button
                onClick={() => { updateSettings({ voiceOutputEnabled: !settings.voiceOutputEnabled }); showSaved(); }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: settings.voiceOutputEnabled ? 'var(--hud-accent)' : 'var(--hud-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.voiceOutputEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Falar as respostas sozinho" description="Lê cada resposta em voz alta assim que termina">
              <button
                onClick={() => { updateSettings({ voiceAutoplay: !settings.voiceAutoplay }); showSaved(); }}
                disabled={!settings.voiceOutputEnabled}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: settings.voiceAutoplay && settings.voiceOutputEnabled ? 'var(--hud-accent)' : 'var(--hud-bg-tertiary)',
                  opacity: settings.voiceOutputEnabled ? 1 : 0.4,
                  cursor: settings.voiceOutputEnabled ? 'pointer' : 'default',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.voiceAutoplay && settings.voiceOutputEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Voz" description="Motor e voz usados nas respostas faladas">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    background: ttsBackend?.available ? 'var(--hud-success)' : 'var(--hud-text-tertiary)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--hud-text-dim)' }}>
                  {ttsBackend === null ? 'Verificando...'
                    : ttsBackend.available ? `${ttsBackend.backend}${ttsBackend.voice_id ? ` / ${ttsBackend.voice_id}` : ''}`
                    : 'Não configurada'}
                </span>
              </div>
            </SettingRow>
            <SettingRow label="Reconhecimento de fala" description="Precisa do Whisper, Deepgram ou outro motor de fala">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    background: speechBackendAvailable === true ? 'var(--hud-success)'
                      : speechBackendAvailable === false ? 'var(--hud-text-tertiary)'
                      : 'var(--hud-text-tertiary)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--hud-text-dim)' }}>
                  {speechBackendAvailable === null ? 'Verificando...'
                    : speechBackendAvailable ? 'Disponível'
                    : 'Não configurada'}
                </span>
              </div>
            </SettingRow>
            {!speechBackendAvailable && speechBackendAvailable !== null && (
              <div className="text-xs mt-2 px-1" style={{ color: 'var(--hud-text-tertiary)' }}>
                Configure um motor de fala para usar o microfone. Veja a <a href="https://open-jarvis.github.io/OpenJarvis/user-guide/tools/" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--hud-accent)' }}>documentação</a> para saber mais.
              </div>
            )}
          </Section>

          {/* Data */}
          <Section title="Dados">
            <SettingRow label="Conversas" description={`${conversations.length} salvas neste computador`}>
              <div className="flex gap-2">
                <button
                  onClick={handleExport}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                  style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text-dim)', border: '1px solid var(--hud-border)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--hud-bg-tertiary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--hud-bg-secondary)')}
                >
                  <Download size={12} /> Exportar
                </button>
                <button
                  onClick={handleImport}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                  style={{ background: 'var(--hud-bg-secondary)', color: 'var(--hud-text-dim)', border: '1px solid var(--hud-border)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--hud-bg-tertiary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--hud-bg-secondary)')}
                >
                  <Upload size={12} /> Importar
                </button>
              </div>
            </SettingRow>
            <SettingRow label="Apagar tudo" description="Apaga todas as conversas para sempre">
              <button
                onClick={handleClear}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                style={{
                  color: confirmClear ? 'white' : 'var(--hud-danger)',
                  background: confirmClear ? 'var(--hud-danger)' : 'transparent',
                  border: '1px solid var(--hud-danger)',
                }}
                onMouseEnter={(e) => { if (!confirmClear) e.currentTarget.style.background = 'rgba(220,38,38,0.1)'; }}
                onMouseLeave={(e) => { if (!confirmClear) e.currentTarget.style.background = 'transparent'; }}
              >
                <Trash2 size={12} /> {confirmClear ? 'Clique de novo para confirmar' : 'Limpar'}
              </button>
            </SettingRow>
          </Section>

          {/* About */}
          <Section title="Sobre">
            <div className="text-sm" style={{ color: 'var(--hud-text-dim)' }}>
              <p className="mb-2">
                <span className="font-semibold" style={{ color: 'var(--hud-text)' }}>Machina</span> — sua assistente de IA local.
              </p>
              <p className="text-xs" style={{ color: 'var(--hud-text-tertiary)' }}>
                Baseado no OpenJarvis, projeto de código aberto de Stanford (SAIL).
              </p>
              <div className="flex gap-3 mt-3 text-xs">
                <a
                  href="https://openjarvis.stanford.edu/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--hud-accent)' }}
                >
                  Site do OpenJarvis
                </a>
                <a
                  href="https://open-jarvis.github.io/OpenJarvis/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--hud-accent)' }}
                >
                  Documentação
                </a>
              </div>
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
