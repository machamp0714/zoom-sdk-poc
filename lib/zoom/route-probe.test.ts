import { describe, it, expect } from 'vitest';
import { summarizeSelectedRoute, pickPrimaryRoute, type SelectedRoute } from './route-probe';

// 実機 getStats（Issue #1 検証, docs/samples/connection-test-samples.json）に基づく最小フィクスチャ。
// Zoom Web SDK は selected pair の local 側が TURN/TLS/443 の relay になる。
const RAW = [
  { id: 'cp1', type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.111, localCandidateId: 'L1', remoteCandidateId: 'R1', bytesSent: 1000, bytesReceived: 2000 },
  { id: 'cp2', type: 'candidate-pair', state: 'failed', nominated: false, localCandidateId: 'L2', remoteCandidateId: 'R1' },
  { id: 'L1', type: 'local-candidate', candidateType: 'relay', protocol: 'udp', relayProtocol: 'tls', address: '144.195.27.221', port: 52833, url: 'turns:turnsjc01.sjc.zoom.us:443?transport=tcp' },
  { id: 'L2', type: 'local-candidate', candidateType: 'host', protocol: 'udp', address: '192.168.1.5', port: 50000 },
  { id: 'R1', type: 'remote-candidate', candidateType: 'host', protocol: 'udp', address: '144.195.73.78', port: 8803 },
  { id: 'rtp', type: 'outbound-rtp', kind: 'video', bytesSent: 999 },
];

describe('summarizeSelectedRoute', () => {
  it('picks the nominated/succeeded pair and resolves relay local + host remote', () => {
    const r = summarizeSelectedRoute(RAW);
    expect(r.connected).toBe(true);
    expect(r.rttMs).toBeCloseTo(111); // 0.111s -> 111ms
    expect(r.local).toMatchObject({ candidateType: 'relay', relayProtocol: 'tls', port: 52833, url: 'turns:turnsjc01.sjc.zoom.us:443?transport=tcp' });
    expect(r.remote).toMatchObject({ candidateType: 'host', address: '144.195.73.78' });
  });

  it('flags TURN/TLS/443 relay usage (restricted-network fallback marker)', () => {
    const r = summarizeSelectedRoute(RAW);
    expect(r.viaTurnTls443).toBe(true);
    expect(r.relayCandidates).toHaveLength(1);
  });

  it('falls back to any succeeded pair when none is nominated', () => {
    const noNominate = RAW.map((s) => (s.type === 'candidate-pair' ? { ...s, nominated: false } : s));
    expect(summarizeSelectedRoute(noNominate).connected).toBe(true);
  });

  it('reports disconnected when no candidate-pair succeeded', () => {
    const r = summarizeSelectedRoute([{ id: 'x', type: 'inbound-rtp' }]);
    expect(r.connected).toBe(false);
    expect(r.local).toBeNull();
    expect(r.viaTurnTls443).toBe(false);
  });
});

const disconnected: SelectedRoute = { connected: false, rttMs: null, local: null, remote: null, viaTurnTls443: false, relayCandidates: [] };
const plainHost: SelectedRoute = { connected: true, rttMs: 20, local: { candidateType: 'host' }, remote: { candidateType: 'host' }, viaTurnTls443: false, relayCandidates: [] };
const turnTls: SelectedRoute = { connected: true, rttMs: 111, local: { candidateType: 'relay', relayProtocol: 'tls', url: 'turns:x:443' }, remote: { candidateType: 'host' }, viaTurnTls443: true, relayCandidates: [] };

describe('pickPrimaryRoute', () => {
  it('returns null when nothing is connected', () => {
    expect(pickPrimaryRoute([disconnected, disconnected])).toBeNull();
    expect(pickPrimaryRoute([])).toBeNull();
  });

  it('returns a connected route over disconnected ones', () => {
    expect(pickPrimaryRoute([disconnected, plainHost])).toBe(plainHost);
  });

  it('prefers a TURN/TLS/443 route (most informative) when multiple are connected', () => {
    expect(pickPrimaryRoute([plainHost, turnTls])).toBe(turnTls);
  });
});
