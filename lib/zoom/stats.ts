// Zoom の video/audio-statistic-data-change ／ getVideo|AudioStatisticData() ペイロード。
// Issue #1 実機検証で、SDK 2.4.5 では bitrate/rtt/jitter/loss が QSS なしで実値で流れることを確認
// （→ docs/connection-test.md §1）。欠落フィールドは null フォールバックする。
export interface ZoomQosSample {
  avg_loss?: number; // 0..1 のロス率
  jitter?: number; // ms
  rtt?: number; // ms
  bandwidth?: number; // bps
  bitrate?: number | string; // bps（audio は string で返る版がある）
  fps?: number;
  width?: number;
  height?: number;
}

export interface QualityView {
  packetLossPct: number | null;
  jitterMs: number | null;
  rttMs: number | null;
  bandwidthKbps: number | null;
  bitrateKbps: number | null;
  fps: number | null;
  resolution: string | null;
}

// bps（number|string）→ kbps。欠落・非数は null。
function toKbps(bps: number | string | undefined): number | null {
  if (bps == null) return null;
  const n = typeof bps === 'string' ? Number(bps) : bps;
  return Number.isFinite(n) ? n / 1000 : null;
}

export function normalizeQos(s: ZoomQosSample): QualityView {
  return {
    packetLossPct: s.avg_loss != null ? s.avg_loss * 100 : null,
    jitterMs: s.jitter ?? null,
    rttMs: s.rtt ?? null,
    bandwidthKbps: toKbps(s.bandwidth),
    bitrateKbps: toKbps(s.bitrate),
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
