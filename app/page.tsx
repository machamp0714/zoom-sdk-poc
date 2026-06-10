'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES, type Role } from '@/lib/zoom/roles';

export default function LobbyPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [sessionName, setSessionName] = useState('interview-poc');
  const [role, setRole] = useState<Role>('panelist');

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim() || !sessionName.trim()) return;
    const q = new URLSearchParams({ name: name.trim(), sessionName: sessionName.trim(), role });
    router.push(`/precall?${q.toString()}`);
  }

  return (
    <main style={{ padding: 24, maxWidth: 420 }}>
      <h1>Zoom Video SDK POC — ロビー</h1>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, marginTop: 16 }}>
        <label style={{ display: 'grid', gap: 4 }}>名前
          <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>セッション名
          <input aria-label="sessionName" value={sessionName} onChange={(e) => setSessionName(e.target.value)} required />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>役割
          <select aria-label="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <button type="submit">接続テストへ</button>
      </form>
    </main>
  );
}
