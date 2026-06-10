import { describe, it, expect } from 'vitest';
import { normalizeQos, networkLabel } from './stats';

describe('normalizeQos', () => {
  it('maps present Zoom QoS fields to a view model', () => {
    const v = normalizeQos({ avg_loss: 0.012, jitter: 8, rtt: 40, bandwidth: 1200, fps: 24, width: 640, height: 360 });
    expect(v.packetLossPct).toBeCloseTo(1.2);
    expect(v.jitterMs).toBe(8);
    expect(v.rttMs).toBe(40);
    expect(v.bandwidthKbps).toBe(1200);
    expect(v.fps).toBe(24);
    expect(v.resolution).toBe('640x360');
  });
  it('returns null for fields Zoom does not provide (no bitrate/jitter)', () => {
    const v = normalizeQos({ fps: 30, width: 1280, height: 720 });
    expect(v.jitterMs).toBeNull();
    expect(v.bandwidthKbps).toBeNull();
    expect(v.packetLossPct).toBeNull();
    expect(v.resolution).toBe('1280x720');
  });
});

describe('networkLabel', () => {
  it('classifies 0-5 levels', () => {
    expect(networkLabel(0)).toBe('bad');
    expect(networkLabel(1)).toBe('bad');
    expect(networkLabel(2)).toBe('normal');
    expect(networkLabel(3)).toBe('good');
    expect(networkLabel(5)).toBe('good');
  });
});
