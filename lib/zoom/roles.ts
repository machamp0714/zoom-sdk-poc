export type Role = 'moderator' | 'panelist' | 'observer';

export const ROLES: Role[] = ['moderator', 'panelist', 'observer'];

// Zoom Video SDK JWT role_type: 1 = host/co-host, 0 = participant.
// observer の「視聴のみ」はトークンでは表現できず、アプリ層 + host 制御で担保する。
export function roleTypeFor(role: Role): 0 | 1 {
  return role === 'moderator' ? 1 : 0;
}

export function canBroadcast(role: Role): boolean {
  return role === 'moderator' || role === 'panelist';
}

export function canRecord(role: Role): boolean {
  return role === 'moderator';
}

export function canManageParticipants(role: Role): boolean {
  return role === 'moderator';
}
