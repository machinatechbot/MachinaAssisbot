import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import './newsLayer.css';

const COMMON = ['Economia', 'Bitcoin', 'Inteligência artificial', 'Guerra', 'Política', 'Clima', 'Saúde', 'Tecnologia', 'Futebol', 'Ciência'];
const MOST = 8;

interface TopicsDialogProps {
  topics: string[];
  /** Mais buscados no Brasil agora. */
  trending: string[];
  onSave: (topics: string[]) => void;
  onClose: () => void;
}

/** Escolha dos assuntos que pesam mais na seleção das notícias. */
export function TopicsDialog({ topics, trending, onSave, onClose }: TopicsDialogProps) {
  const [marked, setMarked] = useState(topics);
  const [text, setText] = useState('');
  const full = marked.length >= MOST;
  const toggle = (t: string) => setMarked((m) => (m.includes(t) ? m.filter((o) => o !== t) : full ? m : [...m, t]));
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (t && !marked.includes(t)) toggle(t);
    setText('');
  };
  const chips = (list: string[]) => (
    <div className="tchips">
      {list.map((t) => (
        <button key={t} type="button" aria-pressed={marked.includes(t)} disabled={full && !marked.includes(t)} onClick={() => toggle(t)}>
          {t}
        </button>
      ))}
    </div>
  );

  return createPortal(
    <div
      className="tdlg-ov"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="tdlg" role="dialog" aria-modal="true" aria-label="Assuntos das notícias">
        <h2>ASSUNTOS IMPORTANTES AGORA</h2>
        <p>Marque até {MOST}. Eles entram junto com os destaques do mundo.</p>
        {chips([...new Set([...COMMON, ...marked])])}
        <form onSubmit={add}>
          <input autoFocus value={text} maxLength={60} onChange={(e) => setText(e.target.value)} placeholder="Outro assunto" aria-label="Outro assunto" />
          <button type="submit" disabled={full || !text.trim()}>
            ADICIONAR
          </button>
        </form>
        {trending.length > 0 && (
          <>
            <h3>MAIS BUSCADOS NO BRASIL AGORA</h3>
            {chips(trending.filter((t) => !marked.includes(t)))}
          </>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            CANCELAR
          </button>
          <button type="button" className="go" onClick={() => onSave(marked)}>
            SALVAR
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
