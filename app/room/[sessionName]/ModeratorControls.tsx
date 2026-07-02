'use client';
import { useEffect, useState } from 'react';
import { participantRole } from '@/lib/zoom/identity';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any };
type U = { userId: number; displayName: string; role: Role | null };

export function ModeratorControls({ client }: Props) {
  const [others, setOthers] = useState<U[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      const me = client.getCurrentUserInfo().userId;
      setOthers(client.getAllUser().filter((u: any) => u.userId !== me)
        .map((u: any) => ({ userId: u.userId, displayName: u.displayName, role: participantRole(u) })));
    };
    refresh();
    client.on('user-added', refresh);
    client.on('user-removed', refresh);
    return () => { client.off('user-added', refresh); client.off('user-removed', refresh); };
  }, [client]);

  async function kick(userId: number, name: string) {
    if (!confirm(`${name} を退出させますか？`)) return;
    setBusy(userId); setError(null);
    try {
      await client.removeUser(userId); // host のみ・client 側で完結（livekit はサーバー API 必須）
    } catch (e) { setError(String(e)); }
    finally { setBusy(null); }
  }

  return (
    <section data-testid="moderator-controls" style={{ padding: 8, border: '1px solid #ccc', borderRadius: 4, fontSize: 13 }}>
      <strong>参加者管理（モデレーターのみ）</strong>
      {error && <p style={{ color: 'red' }}>エラー: {error}</p>}
      <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
        {others.length === 0 && <li>他の参加者なし</li>}
        {others.map((u) => (
          <li key={u.userId}>
            {u.displayName}{u.role === 'observer' && ' 👁観察者'}{' '}
            <button data-testid={`btn-kick-${u.userId}`} onClick={() => kick(u.userId, u.displayName)} disabled={busy === u.userId}>
              {busy === u.userId ? '処理中…' : '退出させる'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
