'use client';
import { useEffect, useRef } from 'react';
import { isVisibleTo, participantRole } from '@/lib/zoom/identity';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; stream: any; role: Role };

// Zoom Video SDK 2.x: attachVideo が <video-player> 要素を返す。
// video-active-change / peer-video-state-change で参加者の映像 on/off を配線する。
export function VideoGrid({ client, stream, role }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current!;
    const cells = new Map<number, HTMLElement>();

    async function render(userId: number) {
      if (cells.has(userId)) return;
      // 防御: observer は publish しない建前だが、バグで publish されても panelist のグリッドには出さない
      const u = client.getAllUser().find((x: any) => x.userId === userId);
      if (u && !isVisibleTo(role, participantRole(u))) return;
      const el = await stream.attachVideo(userId, 3 /* VideoQuality_360P */);
      const cell = document.createElement('div');
      cell.dataset.userId = String(userId);
      cell.style.cssText = 'width:320px;height:180px;background:#111;';
      cell.appendChild(el as Node);
      container.appendChild(cell);
      cells.set(userId, cell);
    }
    async function unrender(userId: number) {
      const cell = cells.get(userId);
      if (!cell) return;
      await stream.detachVideo(userId);
      cell.remove();
      cells.delete(userId);
    }

    const onPeer = (p: { userId: number; action: 'Start' | 'Stop' }) => {
      if (p.action === 'Start') render(p.userId);
      else unrender(p.userId);
    };
    const onActive = (p: { state: 'Active' | 'Inactive'; userId: number }) => {
      if (p.state === 'Active') render(p.userId);
      else unrender(p.userId);
    };
    client.on('peer-video-state-change', onPeer);
    client.on('video-active-change', onActive);

    // 既に映像 on の参加者を初期描画
    for (const u of client.getAllUser()) if (u.bVideoOn) render(u.userId);

    return () => {
      client.off('peer-video-state-change', onPeer);
      client.off('video-active-change', onActive);
      for (const id of cells.keys()) stream.detachVideo(id).catch(() => {});
    };
  }, [client, stream, role]);

  return <div ref={containerRef} data-testid="video-grid" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} />;
}
