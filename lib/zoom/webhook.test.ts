import { describe, it, expect } from 'vitest';
import { buildSignature, verifySignature, urlValidationResponse } from './webhook';

const SECRET = 'whsec';

describe('webhook signature', () => {
  it('builds a v0= HMAC signature over v0:timestamp:body', () => {
    const sig = buildSignature(SECRET, '1700000000', '{"event":"x"}');
    expect(sig).toMatch(/^v0=[0-9a-f]{64}$/);
  });
  it('verifies a matching signature and rejects a wrong one', () => {
    const body = '{"event":"session.recording_completed"}';
    const ts = '1700000000';
    const good = buildSignature(SECRET, ts, body);
    expect(verifySignature(SECRET, ts, body, good)).toBe(true);
    expect(verifySignature(SECRET, ts, body, 'v0=deadbeef')).toBe(false);
  });
  it('answers the URL validation challenge', () => {
    const r = urlValidationResponse(SECRET, 'abc');
    expect(r.plainToken).toBe('abc');
    expect(r.encryptedToken).toMatch(/^[0-9a-f]{64}$/);
  });
});
