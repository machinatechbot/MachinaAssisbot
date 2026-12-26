import { apiFetch } from './api';

export interface MailAccount {
  id: string;
  email: string;
  unread: number;
  /** Por que a caixa não abriu; vazio = tudo certo. */
  error: string;
  /** Falso quando a conta é gerenciada na aba DADOS. */
  removable: boolean;
}

export interface MailRow {
  account: string;
  uid: number;
  from: string;
  address: string;
  subject: string;
  date: number;
  unread: boolean;
}

export interface MailFeed {
  accounts: MailAccount[];
  messages: MailRow[];
}

export interface MailMessage {
  subject: string;
  from: string;
  to: string;
  text: string;
  attachments: string[];
  cut: boolean;
}

export interface NewMailAccount {
  email: string;
  password: string;
  host: string;
  port: number | null;
  security: 'tls' | 'starttls';
}

async function call<T>(path = '', method = 'GET', body?: unknown): Promise<T> {
  const res = await apiFetch(`/v1/mail${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail;
    throw new Error(typeof detail === 'string' ? detail : `Erro ${res.status}`);
  }
  return res.json();
}

export const fetchMail = () => call<MailFeed>();
export const fetchMessage = (account: string, uid: number) => call<MailMessage>(`/${account}/${uid}`);
export const addMailAccount = (account: NewMailAccount) => call('/accounts', 'POST', account);
export const removeMailAccount = (id: string) => call(`/accounts/${id}`, 'DELETE');
