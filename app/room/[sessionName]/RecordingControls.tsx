'use client';
import { useEffect, useState } from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; sessionName: string };
type View = { status: string; storageKey?: string; fileSize?: number } | null;

export function RecordingControls({ client, sessionName }: Props) {
  const [recording, setRecording] = useState(false);
  const [view, setView] = useState<View>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const res = await fetch(`/api/recording/${encodeURIComponent(sessionName)}`);
      if (res.ok && !cancelled) setView(await res.json());
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => { cancelled = true; clearInterval(id); };
  }, [sessionName]);

  async function start() {
    setError(null);
    try {
      const rec = client.getRecordingClient();
      await rec.startCloudRecording();
      setRecording(true);
    } catch (e) { setError(String(e)); }
  }
  async function stop() {
    try {
      const rec = client.getRecordingClient();
      await rec.stopCloudRecording();
      setRecording(false);
    } catch (e) { setError(String(e)); }
  }

  return (
    <section data-testid="recording-controls" style={{ padding: 8, border: '1px solid #ccc', borderRadius: 4, fontSize: 13 }}>
      <strong>録画</strong>{' '}
      <button data-testid="btn-rec-start" onClick={start} disabled={recording}>録画開始</button>{' '}
      <button data-testid="btn-rec-stop" onClick={stop} disabled={!recording}>録画停止</button>
      {error && <span style={{ color: 'red', marginLeft: 8 }}>{error}</span>}
      {view && (
        <div data-testid="recording-status" style={{ marginTop: 4 }}>
          status: <strong>{view.status}</strong>
          {view.storageKey && <> / minio: <code>{view.storageKey}</code></>}
          {view.fileSize != null && <> / size: {(view.fileSize / 1024 / 1024).toFixed(2)} MB</>}
        </div>
      )}
    </section>
  );
}
