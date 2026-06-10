import { PrecallClient } from './PrecallClient';
import { ROLES, type Role } from '@/lib/zoom/roles';

export default async function PrecallPage({
  searchParams,
}: { searchParams: Promise<{ name?: string; sessionName?: string; role?: string }> }) {
  const sp = await searchParams;
  const name = (sp.name ?? '').trim() || 'ゲスト';
  const sessionName = (sp.sessionName ?? '').trim() || 'interview-poc';
  const role: Role = ROLES.includes(sp.role as Role) ? (sp.role as Role) : 'panelist';
  return <PrecallClient name={name} sessionName={sessionName} role={role} />;
}
