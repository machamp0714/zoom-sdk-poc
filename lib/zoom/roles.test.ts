import { describe, it, expect } from 'vitest';
import { ROLES, roleTypeFor, canBroadcast, canRecord, canManageParticipants } from './roles';

describe('roles', () => {
  it('lists three roles', () => {
    expect(ROLES).toEqual(['moderator', 'panelist', 'observer']);
  });
  it('maps moderator to Zoom host role_type 1', () => {
    expect(roleTypeFor('moderator')).toBe(1);
  });
  it('maps panelist and observer to participant role_type 0', () => {
    expect(roleTypeFor('panelist')).toBe(0);
    expect(roleTypeFor('observer')).toBe(0);
  });
  it('lets moderator and panelist broadcast, observer view-only', () => {
    expect(canBroadcast('moderator')).toBe(true);
    expect(canBroadcast('panelist')).toBe(true);
    expect(canBroadcast('observer')).toBe(false);
  });
  it('restricts recording and participant management to moderator', () => {
    expect(canRecord('moderator')).toBe(true);
    expect(canRecord('panelist')).toBe(false);
    expect(canManageParticipants('observer')).toBe(false);
  });
});
