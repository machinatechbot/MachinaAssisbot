import { useEffect, useState } from 'react';
import { deleteFact, fetchFacts, type MemoryFact } from '../../lib/api';
import { Dialog } from './MailDialogs';

/** O que o Machina guardou para sempre: ver, procurar e apagar. */
export function MemoriesDialog({ onClose }: { onClose: () => void }) {
  const [facts, setFacts] = useState<MemoryFact[]>();
  const [search, setSearch] = useState('');
  const [confirming, setConfirming] = useState('');
  const [error, setError] = useState('');

  const show = (work: Promise<MemoryFact[]>) =>
    work.then(setFacts, (e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    void show(fetchFacts());
  }, []);

  const remove = (text: string) => {
    if (confirming !== text) {
      setConfirming(text);
      return;
    }
    setConfirming('');
    setError('');
    void show(deleteFact(text).then(fetchFacts));
  };

  const found = (facts ?? []).filter((f) => f.text.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Dialog label="Memórias" onClose={onClose}>
      <h2>MEMÓRIAS{facts?.length ? ` // ${facts.length}` : ''}</h2>
      <p>O que o Machina lembra em qualquer conversa. Apagar aqui faz ele esquecer.</p>
      {facts && facts.length > 0 && (
        <form className="madd" onSubmit={(e) => e.preventDefault()}>
          <input autoFocus type="search" aria-label="Procurar" placeholder="Procurar" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
      )}
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      <ul className="maccs mfacts">
        {found.map((f) => (
          <li key={f.text}>
            <span>
              <b>{f.text}</b>
              <small className={f.used ? '' : 'bad'}>
                Guardada em {new Date(f.created * 1000).toLocaleDateString('pt-BR')}
                {!f.used && ' · não usada: parece uma ordem escondida'}
              </small>
            </span>
            <button type="button" onClick={() => remove(f.text)}>
              {confirming === f.text ? 'CONFIRMAR' : 'APAGAR'}
            </button>
          </li>
        ))}
      </ul>
      {!facts && !error && <p>Buscando…</p>}
      {facts && !facts.length && (
        <p>Nenhuma ainda. Ele guarda sozinho a cada 40 mensagens do ao vivo, ou quando você diz “memoriza que…”.</p>
      )}
      {facts && facts.length > 0 && !found.length && <p>Nada com “{search}”.</p>}
      <footer>
        <button type="button" onClick={onClose}>
          FECHAR
        </button>
      </footer>
    </Dialog>
  );
}
