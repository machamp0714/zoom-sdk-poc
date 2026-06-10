import { RoomClient } from './RoomClient';
import { ROLES, type Role } from '@/lib/zoom/roles';

export default async function RoomPage({
  params, searchParams,
}: {
  params: Promise<{ sessionName: string }>;
  searchParams: Promise<{ name?: string; role?: string }>;
}) {
  const { sessionName } = await params;
  const sp = await searchParams;
  const decoded = decodeURIComponent(sessionName);
  const name = sp.name ?? 'ゲスト';
  const role: Role = ROLES.includes(sp.role as Role) ? (sp.role as Role) : 'panelist';
  return (
    <main style={{ padding: 24 }}>
      <h1>セッション: {decoded}</h1>
      <p>あなた: {name}（{role}）</p>
      <RoomClient sessionName={decoded} name={name} role={role} />
    </main>
  );
}
