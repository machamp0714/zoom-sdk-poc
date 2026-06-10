// Zoom の video/audio-statistic-data-change ペイロード（提供フィールドは SDK バージョン依存）。
// LiveKit の標準 RTCStatsReport と異なり bitrate/jitter は欠落しうる（→ cannot-reproduce.md）。
export interface ZoomQosSample {
  avg_loss?: number; // 0..1 のロス率
  jitter?: number; // ms
  rtt?: number; // ms
  bandwidth?: number; // kbps
  fps?: number;
  width?: number;
  height?: number;
}

export interface QualityView {
  packetLossPct: number | null;
  jitterMs: number | null;
  rttMs: number | null;
  bandwidthKbps: number | null;
  fps: number | null;
  resolution: string | null;
}

export function normalizeQos(s: ZoomQosSample): QualityView {
  return {
    packetLossPct: s.avg_loss != null ? s.avg_loss * 100 : null,
    jitterMs: s.jitter ?? null,
    rttMs: s.rtt ?? null,
    bandwidthKbps: s.bandwidth ?? null,
    fps: s.fps ?? null,
    resolution: s.width != null && s.height != null ? `${s.width}x${s.height}` : null,
  };
}

export type NetworkLevel = 0 | 1 | 2 | 3 | 4 | 5;
export function networkLabel(level: NetworkLevel): 'bad' | 'normal' | 'good' {
  if (level <= 1) return 'bad';
  if (level === 2) return 'normal';
  return 'good';
}
