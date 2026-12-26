import { apiFetch } from './api';
import type { ChatMessage, Conversation } from '../types';

export const LIVE_PREFIX = 'ao-vivo-';

export interface LiveMessage extends Pick<ChatMessage, 'id' | 'role' | 'content' | 'timestamp'> {
  /** Id da conversa: uma por dia. */
  chat: string;
}

/** O que foi escrito no CHAT dentro das conversas ao vivo. */
export const liveMessages = (conversations: Conversation[]): LiveMessage[] =>
  conversations
    .filter((c) => c.id.startsWith(LIVE_PREFIX))
    .flatMap((c) => c.messages.filter((m) => m.content).map(({ id, role, content, timestamp }) => ({ id, role, content, timestamp, chat: c.id })));

/** Manda o que falta ao servidor e recebe tudo; a voz lê de lá. */
export async function syncLiveChat(messages: LiveMessage[]): Promise<LiveMessage[]> {
  const res = await apiFetch('/v1/live-chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok) throw new Error(`Erro ${res.status}`);
  return (await res.json()).messages;
}

export const deleteLiveChat = (id: string) => apiFetch(`/v1/live-chat/${id}`, { method: 'DELETE' });
