import { describe, it, expect } from 'vitest';
import { normalizeQos, networkLabel } from './stats';

describe('normalizeQos', () => {
  it('maps present Zoom QoS fields to a view model (bps -> kbps)', () => {
    // SDK 2.4.5 実値形（bandwidth/bitrate は bps）。
    const v = normalizeQos({ avg_loss: 0.012, jitter: 8, rtt: 40, bandwidth: 2028901, bitrate: 154962, fps: 24, width: 640, height: 360 });
    expect(v.packetLossPct).toBeCloseTo(1.2);
    expect(v.jitterMs).toBe(8);
    expect(v.rttMs).toBe(40);
    expect(v.bandwidthKbps).toBeCloseTo(2028.901);
    expect(v.bitrateKbps).toBeCloseTo(154.962);
    expect(v.fps).toBe(24);
    expect(v.resolution).toBe('640x360');
  });
  it('parses string bitrate (audio QoS returns bitrate as string)', () => {
    expect(normalizeQos({ bitrate: '21441.0' }).bitrateKbps).toBeCloseTo(21.441);
  });
  it('returns null for absent fields', () => {
    const v = normalizeQos({ fps: 30, width: 1280, height: 720 });
    expect(v.jitterMs).toBeNull();
    expect(v.bandwidthKbps).toBeNull();
    expect(v.bitrateKbps).toBeNull();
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
