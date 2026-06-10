'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; stream: any };

export function ControlBar({ client, stream }: Props) {
  const router = useRouter();
  const [video, setVideo] = useState(false);
  const [audio, setAudio] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [cameras, setCameras] = useState<{ deviceId: string; label: string }[]>([]);

  useEffect(() => {
    setCameras(stream.getCameraList?.() ?? []);
  }, [stream]);

  async function toggleVideo() {
    if (video) { await stream.stopVideo(); setVideo(false); }
    else {
      const self = client.getCurrentUserInfo().userId;
      await stream.startVideo();
      await stream.attachVideo(self, 3); // 自己ビューは VideoGrid の active-change でも拾う
      setVideo(true);
    }
  }
  async function toggleAudio() {
    if (audio) { await stream.muteAudio(); setAudio(false); }
    else { await stream.startAudio(); setAudio(true); }
  }
  async function toggleShare() {
    if (sharing) { await stream.stopShareScreen(); setSharing(false); }
    else {
      const el = document.querySelector<HTMLVideoElement>('#screen-share')!;
      await stream.startShareScreen(el);
      setSharing(true);
    }
  }
  async function switchCamera(deviceId: string) {
    await stream.switchCamera(deviceId);
  }
  async function leave() {
    await client.leave();
    router.push('/');
  }

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <button data-testid="btn-mic" onClick={toggleAudio}>{audio ? 'ミュート' : 'マイクON'}</button>
      <button data-testid="btn-camera" onClick={toggleVideo}>{video ? 'カメラOFF' : 'カメラON'}</button>
      <button data-testid="btn-share" onClick={toggleShare}>{sharing ? '共有停止' : '画面共有'}</button>
      {cameras.length > 1 && (
        <select data-testid="camera-select" onChange={(e) => switchCamera(e.target.value)}>
          {cameras.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label}</option>)}
        </select>
      )}
      <button data-testid="btn-leave" onClick={leave}>退出</button>
      <video id="screen-share" style={{ display: 'none' }} />
    </div>
  );
}
