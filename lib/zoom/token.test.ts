import { describe, it, expect } from 'vitest';
import { KJUR } from 'jsrsasign';
import { buildVideoSdkJwt } from './token';

const SECRET = 'test-secret';

function decode(jwt: string) {
  const [, payloadB64] = jwt.split('.');
  return JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
}

describe('buildVideoSdkJwt', () => {
  const base = {
    sdkKey: 'KEY', sdkSecret: SECRET, sessionName: 'interview-poc',
    userIdentity: 'alice', role: 'moderator' as const,
  };

  it('signs an HS256 JWT verifiable with the secret', () => {
    const jwt = buildVideoSdkJwt(base, 1_000_000);
    expect(KJUR.jws.JWS.verify(jwt, SECRET, ['HS256'])).toBe(true);
  });

  it('embeds required Video SDK claims', () => {
    const p = decode(buildVideoSdkJwt(base, 1_000_000));
    expect(p.app_key).toBe('KEY');
    expect(p.tpc).toBe('interview-poc');
    expect(p.role_type).toBe(1);
    expect(p.user_identity).toBe('alice');
    expect(p.version).toBe(1);
    expect(p.iat).toBe(1_000_000);
  });

  it('enforces exp at least 1800s after iat', () => {
    const p = decode(buildVideoSdkJwt({ ...base, ttlSec: 60 }, 1_000_000));
    expect(p.exp - p.iat).toBeGreaterThanOrEqual(1800);
  });

  it('adds cloud_recording_option only when requested', () => {
    const host = decode(buildVideoSdkJwt({ ...base, cloudRecording: true }, 1_000_000));
    const guest = decode(buildVideoSdkJwt({ ...base, cloudRecording: false }, 1_000_000));
    expect(host.cloud_recording_option).toBe(1);
    expect(guest.cloud_recording_option).toBeUndefined();
  });
});
