'use client';
import { useEffect, useState } from 'react';
import { probeSelectedRoute } from '@/lib/zoom/pc-capture';
import type { SelectedRoute } from '@/lib/zoom/route-probe';

// 経路診断パネル。生 RTCPeerConnection.getStats() の selected pair を 3 秒間隔で表示する
// （webrtc-internals 同等。SDK API では取れない情報 → docs/connection-test.md §2）。
export function RouteDiagnostics() {
  const [route, setRoute] = useState<SelectedRoute | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const tick = async () => {
      const r = await probeSelectedRoute();
      if (!active) return;
      setRoute(r);
      setReady(true);
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => { active = false; clearInterval(id); };
  }, []);

  const c = route?.local;
  return (
    <aside data-testid="route-diagnostics" style={{ fontSize: 12, padding: 8, border: '1px solid #ccc', borderRadius: 4 }}>
      <h3 style={{ margin: '0 0 8px' }}>経路診断（getStats / webrtc-internals 相当）</h3>
      {!ready ? (
        <div data-testid="route-status">ICE 確立待ち…</div>
      ) : !route?.connected ? (
        <div data-testid="route-status">未接続（selected pair なし）</div>
      ) : (
        <div data-testid="route-detail" style={{ display: 'grid', gap: 2 }}>
          <div>
            selected local: <strong>{c?.candidateType ?? '-'}</strong>
            {c?.relayProtocol ? ` / relayProtocol=${c.relayProtocol}` : ''}
            {c?.protocol ? ` / ${c.protocol}` : ''}
          </div>
          {c?.url && <div>relay: <code>{c.url}</code></div>}
          <div>remote: {route.remote?.candidateType ?? '-'} {route.remote?.address ?? ''}{route.remote?.port ? `:${route.remote.port}` : ''}</div>
          <div>RTT: {route.rttMs != null ? `${route.rttMs.toFixed(0)}ms` : 'N/A'}</div>
          <div>
            TURN/TLS/443 退避:{' '}
            <span data-testid="route-turn443" style={{ color: route.viaTurnTls443 ? '#0a0' : '#666' }}>
              {route.viaTurnTls443 ? '✅ 経由' : '— 非経由'}
            </span>
          </div>
        </div>
      )}
      <p style={{ color: '#999', marginTop: 4 }}>※ SDK API 非公開。メインスレッド生成の PC のみ捕捉（Worker 構成は webrtc-internals 併用）</p>
    </aside>
  );
}
