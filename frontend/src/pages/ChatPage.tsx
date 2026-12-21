import { ChatArea } from '../components/Chat/ChatArea';
import { SystemPanel } from '../components/Chat/SystemPanel';
import { useAppStore } from '../lib/store';
import { useSearchParams } from 'react-router';

export function ChatPage({ voiceMode = false }: { voiceMode?: boolean }) {
  const systemPanelOpen = useAppStore((s) => s.systemPanelOpen);
  const [searchParams] = useSearchParams();
  const voiceRequested = voiceMode || searchParams.get('mode') === 'voice';

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex-1 min-w-0">
        <ChatArea voiceRequested={voiceRequested} />
      </div>
      {systemPanelOpen && <SystemPanel />}
    </div>
  );
}
