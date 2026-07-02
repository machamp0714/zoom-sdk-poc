'use client';
import { useEffect, useRef, useState } from 'react';
import type { Role } from '@/lib/zoom/roles';
import { isVisibleTo, participantRole } from '@/lib/zoom/identity';
import { RoomBody } from './RoomBody';
import { installPeerConnectionCapture } from '@/lib/zoom/pc-capture';

type Props = { sessionName: string; name: string; role: Role };

export function RoomClient({ sessionName, name, role }: Props) {
  const [identity] = useState(() => `${name}-${Math.random().toString(36).slice(2, 8)}`);
  const [status, setStatus] = useState<'idle' | 'joining' | 'joined' | 'error'>('idle');
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [client, setClient] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [stream, setStream] = useState<any>(null);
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

        // SDK ロード前に RTCPeerConnection を捕捉（経路診断パネル用）。
        installPeerConnectionCapture();
        const ZoomVideo = (await import('@zoom/videosdk')).default;
        const c = ZoomVideo.createClient();
        clientRef.current = c;
        await c.init('en-US', 'Global', { patchJsMedia: true });
        c.on('connection-change', (p: { state: string }) => {
          if (p.state === 'Connected') setStatus('joined');
        });
        const recount = () => setCount(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          c.getAllUser().filter((u: any) => isVisibleTo(role, participantRole(u))).length,
        );
        c.on('user-added', recount);
        c.on('user-removed', recount);
        await c.join(session_name, token, name);
        if (cancelled) return;
        setClient(c);
        setStream(c.getMediaStream());
        setStatus('joined');
        recount();
        // 開発時のみ: 接続テスト検証（Playwright ハーネス）から
        // getWebRTCStatsReportData() 等の Stream API を直接叩けるよう公開する。
        if (process.env.NODE_ENV !== 'production') {
          (window as unknown as { __zoom?: unknown }).__zoom = {
            client: c, stream: c.getMediaStream(), role,
          };
        }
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
  if (status === 'joined' && client && stream)
    return <RoomBody client={client} stream={stream} role={role} sessionName={sessionName} />;
  return (
    <section data-testid="room-status">
      <p>状態: {status} / 参加者数: <span data-testid="participant-count">{count}</span></p>
    </section>
  );
}
