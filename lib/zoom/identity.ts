import { ROLES, type Role } from './roles';

// user_identity 形式: "<role>/<base>"。Zoom Video SDK JWT の user_identity は最大 35 文字。
const MAX_IDENTITY_LEN = 35;

export function encodeIdentity(role: Role, base: string): string {
  return `${role}/${base}`.slice(0, MAX_IDENTITY_LEN);
}

export function parseIdentityRole(userIdentity: string | null | undefined): Role | null {
  if (!userIdentity) return null;
  const slash = userIdentity.indexOf('/');
  if (slash < 0) return null;
  const role = userIdentity.slice(0, slash);
  return (ROLES as string[]).includes(role) ? (role as Role) : null;
}

// SDK 2.4.5 の Participant 型では userIdentity は deprecated（後継 userKey）。
// どちらに値が乗るかは実機検証項目 V5 のため、両方を読む。
export function participantRole(u: { userIdentity?: string; userKey?: string }): Role | null {
  return parseIdentityRole(u.userIdentity) ?? parseIdentityRole(u.userKey);
}

// ミラールーム可視性: observer は panelist からのみ不可視。
// 役割を判別できない参加者（null）は「隠さない」側に倒す。
export function isVisibleTo(viewer: Role, participant: Role | null): boolean {
  if (participant !== 'observer') return true;
  return viewer !== 'panelist';
}
