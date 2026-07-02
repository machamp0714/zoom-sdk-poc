'use client';
import { useEffect, useState } from 'react';
import { isVisibleTo, participantRole } from '@/lib/zoom/identity';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; role: Role };
type Row = { userId: number; displayName: string; role: Role | null; isSelf: boolean };

// 全ロール共通の参加者一覧。可視性マトリクスで filter するため、
// panelist の一覧には observer が現れない（V2）。moderator には 👁 バッジ付きで見える（V4）。
export function ParticipantList({ client, role }: Props) {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    const refresh = () => {
      const me = client.getCurrentUserInfo()?.userId;
      setRows(client.getAllUser()
        .map((u: any): Row => ({
          userId: u.userId,
          displayName: u.displayName,
          role: participantRole(u),
          isSelf: u.userId === me,
        }))
        .filter((r: Row) => r.isSelf || isVisibleTo(role, r.role)));
    };
    refresh();
    client.on('user-added', refresh);
    client.on('user-removed', refresh);
    client.on('user-updated', refresh);
    return () => {
      client.off('user-added', refresh);
      client.off('user-removed', refresh);
      client.off('user-updated', refresh);
    };
  }, [client, role]);

  return (
    <section data-testid="participant-list" style={{ padding: 8, border: '1px solid #ccc', borderRadius: 4, fontSize: 13 }}>
      <strong>参加者（{rows.length}）</strong>
      <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
        {rows.map((r) => (
          <li key={r.userId} data-testid={`participant-${r.userId}`}>
            {r.displayName}
            {r.role === 'observer' && <span data-testid={`observer-badge-${r.userId}`}> 👁観察者</span>}
            {r.isSelf && '（自分）'}
          </li>
        ))}
      </ul>
    </section>
  );
}
