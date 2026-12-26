import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  addMailAccount,
  checkMicrosoft,
  deleteMail,
  fetchMessage,
  removeMailAccount,
  startMicrosoft,
  type MailAccount,
  type MailMessage,
  type MailRow,
  type MicrosoftCode,
} from '../../lib/mail';
import './newsLayer.css';
import './mailDialogs.css';

export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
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
  microsoftReady: boolean;
  /** Uma conta entrou ou saiu: recarrega a caixa. */
  onChange: () => Promise<void>;
  onClose: () => void;
}

/** Contas da caixa de entrada: lista, inclusão e remoção. */
export function MailAccountsDialog({ accounts, microsoftReady, onChange, onClose }: MailAccountsDialogProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  const [security, setSecurity] = useState<'tls' | 'starttls'>('tls');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState('');
  /** Marcado à mão; sem escolha, vale o domínio do e-mail. */
  const [microsoftPick, setMicrosoftPick] = useState<boolean>();
  const [clientId, setClientId] = useState('');
  const [code, setCode] = useState<MicrosoftCode>();
  const microsoft = microsoftPick ?? /@(outlook|hotmail|live|msn)\./i.test(email);

  const clear = () => {
    setEmail('');
    setPassword('');
    setHost('');
    setPort('');
    setSecurity('tls');
    setMicrosoftPick(undefined);
    setClientId('');
  };

  useEffect(() => {
    if (!code) return;
    let timer = 0;
    let cancelled = false;
    const ask = async () => {
      try {
        const { done } = await checkMicrosoft();
        if (cancelled) return;
        if (!done) {
          timer = window.setTimeout(() => void ask(), code.interval * 1000);
          return;
        }
        setCode(undefined);
        clear();
        await onChange();
      } catch (e) {
        if (cancelled) return;
        setCode(undefined);
        setError(message(e));
      }
    };
    timer = window.setTimeout(() => void ask(), code.interval * 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // onChange muda a cada atualização da tela e reiniciaria a contagem
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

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
      if (microsoft) {
        setCode(await startMicrosoft(email, clientId));
        return;
      }
      await addMailAccount({ email, password, host, port: port ? Number(port) : null, security });
      clear();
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
      <p>Pode conectar quantas quiser. O Machina lê e, se você confirmar, move para a lixeira. Não envia e não marca como lida.</p>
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
        <label className="mchk">
          <input type="checkbox" checked={microsoft} onChange={(e) => setMicrosoftPick(e.target.checked)} />
          Conta Microsoft (Outlook, Hotmail, Live, Microsoft 365)
        </label>
        {microsoft ? (
          <>
            {!microsoftReady && (
              <label>
                ID do aplicativo (cliente)
                <input required autoComplete="off" placeholder="00000000-0000-0000-0000-000000000000" value={clientId} onChange={(e) => setClientId(e.target.value)} />
              </label>
            )}
            {code ? (
              <div className="mcode" role="status">
                <p>
                  No celular ou em qualquer navegador, abra <b>{code.url}</b>, digite este código e entre com {email}:
                </p>
                <strong>{code.code}</strong>
                <p>Esperando você entrar. Deixe esta janela aberta.</p>
              </div>
            ) : (
              <p>Você entra na página da Microsoft com um código. A senha não passa pelo Machina.</p>
            )}
          </>
        ) : (
          <>
            <label>
              Senha de app
              <input required type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <p>
              Gmail, Yahoo e iCloud não aceitam a senha normal: crie uma senha de app na segurança da conta. Em e-mail
              próprio ou de empresa, costuma ser a senha da caixa.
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
          </>
        )}
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            FECHAR
          </button>
          <button type="submit" className="go" disabled={busy || Boolean(code)}>
            {busy || code ? 'CONECTANDO…' : microsoft ? 'ENTRAR COM A MICROSOFT' : 'CONECTAR'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

/** Leitura de uma mensagem, sempre como texto: nada do HTML dela é executado. */
export function MailMessageDialog({ row, account, onDelete, onClose }: { row: MailRow; account: string; onDelete: () => void; onClose: () => void }) {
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
        <button type="button" onClick={onDelete}>
          APAGAR
        </button>
        <button type="button" autoFocus onClick={onClose}>
          FECHAR
        </button>
      </footer>
    </Dialog>
  );
}

/** Única porta para apagar: vale para o botão da mensagem e para o pedido do assistente. */
export function MailDeleteDialog({ rows, onDone, onClose }: { rows: MailRow[]; onDone: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true);
    try {
      await deleteMail(rows);
      onDone();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  return (
    <Dialog label="Apagar e-mails" onClose={onClose}>
      <h2>APAGAR {rows.length > 1 ? `ESTES ${rows.length} E-MAILS` : 'ESTE E-MAIL'}?</h2>
      <p>Vai para a lixeira da conta. Dá para recuperar por lá enquanto o provedor guardar.</p>
      <ul className="maccs">
        {rows.map((r) => (
          <li key={`${r.account}/${r.uid}`}>
            <span>
              <b>{r.subject}</b>
              <small>
                {r.from} {r.address !== r.from && `<${r.address}>`}
              </small>
            </span>
          </li>
        ))}
      </ul>
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button type="button" autoFocus onClick={onClose}>
          CANCELAR
        </button>
        <button type="button" className="go" disabled={busy} onClick={() => void confirm()}>
          {busy ? 'APAGANDO…' : 'APAGAR'}
        </button>
      </footer>
    </Dialog>
  );
}
