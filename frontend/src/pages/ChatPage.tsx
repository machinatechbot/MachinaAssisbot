import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { ChatArea } from '../components/Chat/ChatArea';
import { SystemPanel } from '../components/Chat/SystemPanel';
import { ConversationList } from '../components/Sidebar/ConversationList';
import { useAppStore } from '../lib/store';

export function ChatPage() {
  const systemPanelOpen = useAppStore((s) => s.systemPanelOpen);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const isEmpty = useAppStore((s) => s.messages.length === 0);
  const createConversation = useAppStore((s) => s.createConversation);
  const [searchParams] = useSearchParams();
  const voiceRequested = searchParams.get('mode') === 'voice';

  return (
    <div className="flex h-full overflow-hidden">
      {sidebarOpen && (
        <aside
          className="hidden md:flex flex-col w-56 shrink-0 px-2 py-2"
          style={{ borderRight: '1px solid var(--hud-border)' }}
          aria-label="Conversas"
        >
          <button
            type="button"
            onClick={() => createConversation()}
            disabled={isEmpty}
            className="flex items-center gap-2 px-3 py-2 mb-1 rounded-lg text-sm cursor-pointer disabled:cursor-default disabled:opacity-50"
            style={{ border: '1px solid var(--hud-border)', color: 'var(--hud-text)' }}
          >
            <Plus size={14} /> Nova conversa
          </button>
          <div className="flex-1 overflow-y-auto">
            <ConversationList searchQuery="" />
          </div>
        </aside>
      )}
      <div className="flex-1 min-w-0">
        <ChatArea voiceRequested={voiceRequested} />
      </div>
      {systemPanelOpen && <SystemPanel />}
    </div>
  );
}
