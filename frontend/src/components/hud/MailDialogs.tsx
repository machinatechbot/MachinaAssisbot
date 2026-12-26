import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  addMailAccount,
  fetchMessage,
  removeMailAccount,
  type MailAccount,
  type MailMessage,
  type MailRow,
} from '../../lib/mail';
import './newsLayer.css';
import './mailDialogs.css';

function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="tdlg-ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="tdlg mdlg" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface MailAccountsDialogProps {
  accounts: MailAccount[];
  /** Uma conta entrou ou saiu: recarrega a caixa. */
  onChange: () => Promise<void>;
  onClose: () => void;
}

/** Contas da caixa de entrada: lista, inclusão e remoção. */
export function MailAccountsDialog({ accounts, onChange, onClose }: MailAccountsDialogProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  const [security, setSecurity] = useState<'tls' | 'starttls'>('tls');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState('');

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await onChange();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await addMailAccount({ email, password, host, port: port ? Number(port) : null, security });
      setEmail('');
      setPassword('');
      setHost('');
      setPort('');
      setSecurity('tls');
    });
  };
  const remove = (id: string) => {
    if (removing !== id) {
      setRemoving(id);
      return;
    }
    setRemoving('');
    void run(() => removeMailAccount(id));
  };

  return (
    <Dialog label="Contas de e-mail" onClose={onClose}>
      <h2>CONTAS DE E-MAIL</h2>
      <p>Pode conectar quantas quiser. O Machina só lê: não envia, não apaga e não marca como lida.</p>
      {accounts.length > 0 && (
        <ul className="maccs">
          {accounts.map((a) => (
            <li key={a.id}>
              <span>
                <b>{a.email}</b>
                <small className={a.error ? 'bad' : ''}>{a.error || `${a.unread} não lidas`}</small>
              </span>
              {a.removable ? (
                <button type="button" disabled={busy} onClick={() => remove(a.id)}>
                  {removing === a.id ? 'CONFIRMAR' : 'REMOVER'}
                </button>
              ) : (
                <small>Gerenciada em DADOS</small>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="madd" onSubmit={add}>
        <h3>ADICIONAR CONTA</h3>
        <label>
          E-mail
          <input autoFocus required type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Senha de app
          <input required type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p>
          Gmail, Yahoo e iCloud não aceitam a senha normal: crie uma senha de app na segurança da conta. Em e-mail
          próprio ou de empresa, costuma ser a senha da caixa. Outlook e Hotmail não aceitam mais senha por IMAP.
        </p>
        <details>
          <summary>Servidor IMAP (só se não for encontrado sozinho)</summary>
          <div className="msrv">
            <label>
              Endereço
              <input placeholder="imap.seudominio.com" value={host} onChange={(e) => setHost(e.target.value)} />
            </label>
            <label>
              Porta
              <input type="number" min={1} max={65535} placeholder={security === 'tls' ? '993' : '143'} value={port} onChange={(e) => setPort(e.target.value)} />
            </label>
            <label>
              Segurança
              <select value={security} onChange={(e) => setSecurity(e.target.value as 'tls' | 'starttls')}>
                <option value="tls">SSL/TLS</option>
                <option value="starttls">STARTTLS</option>
              </select>
            </label>
          </div>
        </details>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            FECHAR
          </button>
          <button type="submit" className="go" disabled={busy}>
            {busy ? 'CONECTANDO…' : 'CONECTAR'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

/** Leitura de uma mensagem, sempre como texto: nada do HTML dela é executado. */
export function MailMessageDialog({ row, account, onClose }: { row: MailRow; account: string; onClose: () => void }) {
  const [mail, setMail] = useState<MailMessage>();
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetchMessage(row.account, row.uid)
      .then((m) => !cancelled && setMail(m))
      .catch((e) => !cancelled && setError(message(e)));
    return () => {
      cancelled = true;
    };
  }, [row]);

  return (
    <Dialog label="Mensagem" onClose={onClose}>
      <h2>{row.subject}</h2>
      <p>
        {/* o nome é escolhido por quem envia: o endereço fica sempre à vista */}
        <b>{row.from}</b> {row.address !== row.from && `<${row.address}>`}
        <br />
        {new Date(row.date * 1000).toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' })} · {account}
      </p>
      {error ? (
        <p className="bad" role="alert">
          {error}
        </p>
      ) : (
        <div className="mbody" tabIndex={0}>
          {mail ? mail.text : 'Abrindo…'}
        </div>
      )}
      {mail?.cut && <p>Mensagem longa: só o começo aparece aqui.</p>}
      {mail && mail.attachments.length > 0 && <p>Anexos (abra pelo seu e-mail): {mail.attachments.join(', ')}</p>}
      <footer>
        <button type="button" autoFocus onClick={onClose}>
          FECHAR
        </button>
      </footer>
    </Dialog>
  );
}
