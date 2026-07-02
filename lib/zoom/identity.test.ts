import { describe, it, expect } from 'vitest';
import { encodeIdentity, parseIdentityRole, participantRole, isVisibleTo } from './identity';

describe('encodeIdentity / parseIdentityRole', () => {
  it('encodes role as "role/base" and parses it back', () => {
    const id = encodeIdentity('observer', 'alice-x1y2z3');
    expect(id).toBe('observer/alice-x1y2z3');
    expect(parseIdentityRole(id)).toBe('observer');
    expect(parseIdentityRole(encodeIdentity('moderator', 'bob'))).toBe('moderator');
    expect(parseIdentityRole(encodeIdentity('panelist', 'carol'))).toBe('panelist');
  });
  it('caps identity at 35 chars (Zoom user_identity limit)', () => {
    const id = encodeIdentity('observer', 'a'.repeat(50));
    expect(id.length).toBe(35);
    expect(parseIdentityRole(id)).toBe('observer'); // role プレフィックスは生き残る
  });
  it('returns null for unknown/missing identities', () => {
    expect(parseIdentityRole(undefined)).toBeNull();
    expect(parseIdentityRole(null)).toBeNull();
    expect(parseIdentityRole('')).toBeNull();
    expect(parseIdentityRole('alice-x1y2z3')).toBeNull(); // 旧形式（role なし）
    expect(parseIdentityRole('admin/alice')).toBeNull(); // 未知ロール
  });
});

describe('participantRole', () => {
  it('reads userIdentity first, falls back to userKey', () => {
    expect(participantRole({ userIdentity: 'observer/a' })).toBe('observer');
    expect(participantRole({ userKey: 'panelist/b' })).toBe('panelist');
    expect(participantRole({ userIdentity: 'observer/a', userKey: 'panelist/b' })).toBe('observer');
    expect(participantRole({})).toBeNull();
  });
});

describe('isVisibleTo', () => {
  it('hides observer from panelist only', () => {
    expect(isVisibleTo('panelist', 'observer')).toBe(false);
    expect(isVisibleTo('moderator', 'observer')).toBe(true);
    expect(isVisibleTo('observer', 'observer')).toBe(true);
  });
  it('shows broadcasters to everyone', () => {
    for (const viewer of ['moderator', 'panelist', 'observer'] as const) {
      expect(isVisibleTo(viewer, 'moderator')).toBe(true);
      expect(isVisibleTo(viewer, 'panelist')).toBe(true);
    }
  });
  it('never hides unidentifiable participants (fail-open)', () => {
    expect(isVisibleTo('panelist', null)).toBe(true);
  });
});
