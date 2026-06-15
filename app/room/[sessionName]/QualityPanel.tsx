'use client';
import { useEffect, useState } from 'react';
import { normalizeQos, networkLabel, type QualityView } from '@/lib/zoom/stats';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any };

export function QualityPanel({ client }: Props) {
  const [video, setVideo] = useState<QualityView | null>(null);
  const [audio, setAudio] = useState<QualityView | null>(null);
  const [net, setNet] = useState<{ uplink: string; downlink: string }>({ uplink: '-', downlink: '-' });

  useEffect(() => {
    const stream = client.getMediaStream();
    stream.subscribeVideoStatisticData?.();
    stream.subscribeAudioStatisticData?.();

    const onVideo = (p: { data: any }) => setVideo(normalizeQos(p.data));
    const onAudio = (p: { data: any }) => setAudio(normalizeQos(p.data));
    const onNet = (p: { level: number; type: 'uplink' | 'downlink' }) =>
      setNet((prev) => ({ ...prev, [p.type]: networkLabel(p.level as any) }));

    client.on('video-statistic-data-change', onVideo);
    client.on('audio-statistic-data-change', onAudio);
    client.on('network-quality-change', onNet);
    return () => {
      client.off('video-statistic-data-change', onVideo);
      client.off('audio-statistic-data-change', onAudio);
      client.off('network-quality-change', onNet);
    };
  }, [client]);

  return (
    <aside data-testid="quality-panel" style={{ fontSize: 12, padding: 8, border: '1px solid #ccc', borderRadius: 4 }}>
      <h3 style={{ margin: '0 0 8px' }}>品質パネル</h3>
      <div>ネットワーク: uplink={net.uplink} / downlink={net.downlink}</div>
      <div>映像: {video ? `${video.resolution ?? '-'} / ${video.fps ?? '-'}fps / ${video.bitrateKbps?.toFixed(0) ?? 'N/A'}kbps / loss=${video.packetLossPct?.toFixed(2) ?? 'N/A'}% / jitter=${video.jitterMs ?? 'N/A'}ms / rtt=${video.rttMs ?? 'N/A'}ms` : '取得待ち'}</div>
      <div>音声: {audio ? `${audio.bitrateKbps?.toFixed(0) ?? 'N/A'}kbps / loss=${audio.packetLossPct?.toFixed(2) ?? 'N/A'}% / jitter=${audio.jitterMs ?? 'N/A'}ms / rtt=${audio.rttMs ?? 'N/A'}ms` : '取得待ち'}</div>
      <p style={{ color: '#999', marginTop: 4 }}>※ bitrate/RTT/jitter/loss は QoS API で取得（受信側 video は相手映像を attach 中のみ）。経路診断は webrtc-internals 経由（→ docs/connection-test.md）</p>
    </aside>
  );
}
