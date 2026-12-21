import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAppStore } from '../lib/store';

// Legacy routes still deep-link: open the matching HUD window and land on the
// dashboard instead of navigating to a full page.
export function RouteToWindow({ windowKey }: { windowKey: string }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const openWindow = useAppStore((s) => s.openWindow);

  useEffect(() => {
    // /chat?mode=voice deep-links open the voice chat window.
    const key = windowKey === 'chat' && searchParams.get('mode') === 'voice'
      ? 'chat-voice'
      : windowKey;
    openWindow(key);
    navigate('/', { replace: true });
  }, [windowKey, searchParams, openWindow, navigate]);

  return null;
}
