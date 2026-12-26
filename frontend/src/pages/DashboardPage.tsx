import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MachinaHud, type HudAction } from '../components/hud/MachinaHud';
import type { HudTelemetry } from '../components/hud/hudEngine';
import { WindowHost, type HudWindowId } from '../components/hud/WindowHost';
import { NewsLayer } from '../components/hud/NewsLayer';
import { TopicsDialog } from '../components/hud/TopicsDialog';
import { MailAccountsDialog, MailDeleteDialog, MailMessageDialog } from '../components/hud/MailDialogs';
import {
  checkHealth,
  fetchAvatarState,
  fetchSystemTelemetry,
  focusWindow,
  setAvatarFlag,
  setLiveMode,
  type AvatarState,
} from '../lib/api';
import { fetchMail, fetchPendingDelete, type MailFeed, type MailRow } from '../lib/mail';
import { MemoriesDialog } from '../components/hud/MemoriesDialog';
import { liveMessages, syncLiveChat } from '../lib/liveChat';
import { useAppStore } from '../lib/store';
import {
  fetchCandles,
  fetchNews,
  fetchQuotes,
  saveTopics,
  type Candle,
  type NewsFeed,
  type NewsItem,
  type Quote,
} from '../lib/world';

/** Estado do modo ao vivo (avatar flutuante e microfone), vindo do servidor. */
function useAvatarState() {
  const [state, setState] = useState<AvatarState>();
  useEffect(() => {
    let cancelled = false;
    const poll = () =>
      fetchAvatarState()
        .then((next) => !cancelled && setState(next))
        .catch(() => {}); // servidor indisponível: mantém o último estado
    void poll();
    const timer = window.setInterval(() => void poll(), 400);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  return [state, setState] as const;
}

/** Repete `load` a cada `ms`; se falhar, mantém o último resultado. */
function usePolled<T>(load: () => Promise<T>, ms: number, initial: T) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    let cancelled = false;
    const run = () =>
      load()
        .then((next) => !cancelled && setValue(next))
        .catch(() => {});
    void run();
    const timer = window.setInterval(() => void run(), ms);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load, ms]);
  return [value, setValue] as const;
}

const NO_NEWS: NewsFeed = { topics: [], trending: [], items: [] };
const NO_QUOTES: Quote[] = [];
const loadNews = () => fetchNews();

export function DashboardPage() {
  const savings = useAppStore((state) => state.savings);
  const conversations = useAppStore((state) => state.conversations);
  const [hw, setHw] = useState<HudTelemetry['hw']>();
  const [connected, setConnected] = useState(false);
  const [openWindow, setOpenWindow] = useState<HudWindowId | null>(null);
  const [voice, setVoice] = useAvatarState();
  const [feed, setFeed] = usePolled(loadNews, 60_000, NO_NEWS);
  const [quotes] = usePolled(fetchQuotes, 30_000, NO_QUOTES);
  const [asset, setAsset] = useState('BTC');
  const loadChart = useCallback(async () => ({ asset, candles: await fetchCandles(asset) }), [asset]);
  const [chart] = usePolled(loadChart, 120_000, { asset: '', candles: [] as Candle[] });
  const [shown, setShown] = useState<{ items: NewsItem[]; request: number }>({ items: [], request: 0 });
  const [choosing, setChoosing] = useState(false);
  const [mail, setMail] = usePolled<MailFeed | undefined>(fetchMail, 60_000, undefined);
  const [mailAccounts, setMailAccounts] = useState(false);
  const [memories, setMemories] = useState(false);
  const [reading, setReading] = useState<MailRow>();
  const [deleting, setDeleting] = useState<MailRow[]>([]);

  const world = useMemo(
    // enquanto o gráfico novo não chega, não mostra o do ativo anterior
    () => ({ news: feed.items, quotes, asset, candles: chart.asset === asset ? chart.candles : [] }),
    [feed.items, quotes, asset, chart],
  );
  const showNews = (items: NewsItem[]) => setShown((s) => ({ items, request: s.request + 1 }));

  // pedido feito por voz ou chat ("me mostra as notícias")
  const asked = voice?.news;
  const lastAsked = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!asked) return;
    const first = lastAsked.current === undefined;
    if (asked.seq === lastAsked.current) return;
    lastAsked.current = asked.seq;
    if (first) return; // pedido antigo, de antes de abrir esta tela
    if (!asked.count) {
      showNews([]);
      return;
    }
    fetchNews(asked.topic)
      .then((f) => {
        showNews(f.items.slice(0, asked.count));
        return focusWindow();
      })
      .catch((e: Error) => toast.error(e.message));
  }, [asked]);

  // conversas ao vivo: o CHAT e a voz enxergam as mesmas mensagens
  const mergeLive = useAppStore((state) => state.mergeLiveMessages);
  const streaming = useAppStore((state) => state.streamState.isStreaming);
  const sent = useRef(new Set<string>());
  const revision = voice?.live_chat;
  const unsent = streaming ? 0 : liveMessages(conversations).filter((m) => !sent.current.has(m.id)).length;
  useEffect(() => {
    if (revision === undefined || streaming) return; // no meio de uma resposta, espera
    const fresh = liveMessages(useAppStore.getState().conversations).filter((m) => !sent.current.has(m.id));
    syncLiveChat(fresh)
      .then((all) => {
        for (const m of [...fresh, ...all]) sent.current.add(m.id);
        if (!useAppStore.getState().streamState.isStreaming) mergeLive(all);
      })
      .catch(() => {}); // tenta de novo na próxima mudança
  }, [revision, streaming, unsent, mergeLive]);

  // o assistente pediu para apagar e-mails: quem decide é a pessoa, aqui
  const deleteAsked = voice?.mail_delete;
  const lastDelete = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (deleteAsked === undefined || deleteAsked === lastDelete.current) return;
    const first = lastDelete.current === undefined;
    lastDelete.current = deleteAsked;
    if (first) return;
    fetchPendingDelete()
      .then((rows) => {
        setDeleting(rows);
        return focusWindow();
      })
      .catch((e: Error) => toast.error(e.message));
  }, [deleteAsked]);

  const openLight = (id: string) =>
    setShown((s) => {
      const item = feed.items.find((n) => n.id === id);
      return !item || s.items.some((n) => n.id === id) ? s : { ...s, items: [...s.items, item] };
    });

  const changeTopics = async (topics: string[]) => {
    setChoosing(false);
    try {
      await saveTopics(topics);
      setFeed(await fetchNews());
    } catch (error) {
      toast.error(`Não consegui salvar os assuntos: ${error instanceof Error ? error.message : error}`);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const [sys, reachable] = await Promise.all([
        fetchSystemTelemetry().catch(() => null),
        checkHealth().catch(() => false),
      ]);
      if (cancelled) return;
      const gpu = sys?.gpus[0];
      setConnected(Boolean(reachable));
      setHw(
        sys
          ? {
              cpuPct: sys.cpu_pct,
              cpuTempC: sys.cpu_temp_c,
              threads: sys.threads,
              ramUsedGb: sys.ram_used_gb,
              ramTotalGb: sys.ram_total_gb,
              gpu: gpu && {
                utilPct: gpu.util_pct,
                memUsedGb: gpu.mem_used_gb,
                memTotalGb: gpu.mem_total_gb,
                tempC: gpu.temp_c,
              },
              disks: sys.disks.map((d) => ({ label: d.mount, usedGb: d.used_gb, totalGb: d.total_gb })),
              procs: sys.top_processes.map((p) => ({ name: p.name, pct: p.cpu_pct })),
            }
          : undefined,
      );
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const replies = useMemo(
    () =>
      conversations
        .flatMap((c) => c.messages)
        .filter((m) => m.role === 'assistant' && m.telemetry)
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-44)
        .map(({ telemetry: t }) => ({
          tokensPerSec: t?.tokens_per_sec,
          ttftMs: t?.ttft_ms,
          totalMs: t?.total_ms,
          complexity: t?.complexity_score,
        })),
    [conversations],
  );

  const telemetry = useMemo<HudTelemetry>(
    () => ({
      totalRequests: savings?.total_calls,
      totalTokens: savings?.total_tokens,
      inputTokens: savings?.total_prompt_tokens,
      outputTokens: savings?.total_completion_tokens,
      replies,
      hw,
    }),
    [savings, replies, hw],
  );

  const handleAction = async (action: HudAction) => {
    if (action === 'live' || action === 'mute') {
      try {
        if (action === 'live') await setLiveMode(!voice?.live);
        else await setAvatarFlag('muted', !voice?.muted);
        setVoice(await fetchAvatarState());
      } catch (error) {
        toast.error(`Não consegui mudar o modo ao vivo: ${error instanceof Error ? error.message : error}`);
      }
      return;
    }
    if (action === 'news') {
      if (feed.items.length) showNews(feed.items);
      else toast.error('As notícias ainda não chegaram.');
      return;
    }
    if (action === 'memories') {
      setMemories(true);
      return;
    }
    if (action === 'mail') {
      setMailAccounts(true);
      return;
    }
    if (action === 'topics') {
      setChoosing(true);
      return;
    }
    setOpenWindow(action === 'text' ? 'chat' : action);
  };

  const closeWindow = useCallback(() => setOpenWindow(null), []);
  const closeMemories = useCallback(() => setMemories(false), []);
  const closeAccounts = useCallback(() => setMailAccounts(false), []);
  const closeMessage = useCallback(() => setReading(undefined), []);
  const closeDelete = useCallback(() => setDeleting([]), []);

  return (
    <div style={{ height: '100%', width: '100%' }}>
      <MachinaHud
        telemetry={telemetry}
        world={world}
        mail={mail}
        voice={voice}
        connected={connected}
        onAction={handleAction}
        onNews={openLight}
        onAsset={setAsset}
        onMail={(account, uid) => setReading(mail?.messages.find((m) => m.account === account && m.uid === uid))}
      />
      <NewsLayer {...shown} onChange={(items) => setShown((s) => ({ ...s, items }))} />
      {choosing && (
        <TopicsDialog topics={feed.topics} trending={feed.trending} onSave={changeTopics} onClose={() => setChoosing(false)} />
      )}
      {memories && <MemoriesDialog onClose={closeMemories} />}
      {mailAccounts && (
        <MailAccountsDialog
          accounts={mail?.accounts ?? []}
          microsoftReady={Boolean(mail?.microsoft_ready)}
          onChange={async () => setMail(await fetchMail())}
          onClose={closeAccounts}
        />
      )}
      {reading && (
        <MailMessageDialog
          row={reading}
          account={mail?.accounts.find((a) => a.id === reading.account)?.email ?? ''}
          onDelete={() => {
            setDeleting([reading]);
            closeMessage();
          }}
          onClose={closeMessage}
        />
      )}
      {deleting.length > 0 && (
        <MailDeleteDialog
          rows={deleting}
          onDone={() => {
            closeDelete();
            fetchMail().then(setMail, (e: Error) => toast.error(e.message));
          }}
          onClose={closeDelete}
        />
      )}
      <WindowHost open={openWindow} onSelect={setOpenWindow} onClose={closeWindow} />
    </div>
  );
}
