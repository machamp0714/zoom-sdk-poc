'use client';
import { useEffect, useRef, useState } from 'react';
import type { Role } from '@/lib/zoom/roles';

type Props = { sessionName: string; name: string; role: Role };

export function RoomClient({ sessionName, name, role }: Props) {
  const [identity] = useState(() => `${name}-${Math.random().toString(36).slice(2, 8)}`);
  const [status, setStatus] = useState<'idle' | 'joining' | 'joined' | 'error'>('idle');
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const clientRef = useRef<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setStatus('joining');
        const res = await fetch('/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_name: sessionName, user_identity: identity, role }),
        });
        if (!res.ok) throw new Error(`token HTTP ${res.status}`);
        const { token, session_name } = await res.json();

        const ZoomVideo = (await import('@zoom/videosdk')).default;
        const client = ZoomVideo.createClient();
        clientRef.current = client;
        await client.init('en-US', 'Global', { patchJsMedia: true });
        client.on('connection-change', (p: { state: string }) => {
          if (p.state === 'Connected') setStatus('joined');
        });
        const recount = () => setCount(client.getAllUser().length);
        client.on('user-added', recount);
        client.on('user-removed', recount);
        await client.join(session_name, token, name);
        if (cancelled) return;
        setStatus('joined');
        recount();
      } catch (e) {
        if (!cancelled) { setError(String(e)); setStatus('error'); }
      }
    })();
    return () => {
      cancelled = true;
      const c = clientRef.current as { leave?: () => Promise<void> } | null;
      c?.leave?.().catch(() => {});
    };
  }, [sessionName, identity, name, role]);

  if (status === 'error') return <p style={{ color: 'red' }} data-testid="room-error">接続エラー: {error}</p>;
  return (
    <section data-testid="room-status">
      <p>状態: {status} / 参加者数: <span data-testid="participant-count">{count}</span></p>
    </section>
  );
}
