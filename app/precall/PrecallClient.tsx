'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { name: string; sessionName: string; role: Role };
type Row = { name: string; ok: boolean | null; detail?: string };

// Zoom Probe SDK (@zoom/probesdk) の Prober を使った接続テスト。
// 実 API: requestMediaDevicePermission / requestMediaDevices / startToDiagnose / cleanup
export function PrecallClient({ name, sessionName, role }: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [passed, setPassed] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setRunning(true); setRows([]); setPassed(null); setError(null);
    const out: Row[] = [];
    const push = (r: Row) => { out.push(r); setRows([...out]); };
    let prober: any = null;
    try {
      const mod: any = await import('@zoom/probesdk').catch(() => null);
      if (!mod?.Prober) throw new Error('Probe SDK をロードできません（@zoom/probesdk）');
      prober = new mod.Prober();

      // 1. デバイス（カメラ/マイク権限）+ 列挙
      let deviceOk = false; let deviceDetail = '';
      try {
        const perm = await prober.requestMediaDevicePermission({ audio: true, video: true });
        if (perm?.error) {
          deviceDetail = String(perm.error?.message ?? perm.error);
        } else {
          const dev = await prober.requestMediaDevices().catch(() => null);
          const n = dev?.devices?.length ?? 0;
          deviceOk = true;
          deviceDetail = `${n} デバイス検出`;
          if (perm?.stream) prober.releaseMediaStream?.(perm.stream);
        }
      } catch (e) { deviceDetail = String(e); }
      push({ name: 'デバイス（カメラ/マイク権限）', ok: deviceOk, detail: deviceDetail });

      // 2. ネットワーク / Zoom インフラ（startToDiagnose の総合診断）
      let netOk = false; let netDetail = '';
      try {
        // prober.js / prober.wasm は public/ から配信（@zoom/probesdk/dist からコピー）。
        // 空文字を渡すと同一オリジンの /prober.js を 404 で取りに行き診断がハングする。
        const report = await prober.startToDiagnose(
          '/prober.js', '/prober.wasm',
          { probeDuration: 8000, connectTimeout: 15000, domain: 'zoom.us' },
          () => {},
        );
        netOk = !!report;
        netDetail = report?.networkDiagnosticResult ? '診断レポート取得' : 'レポート空';
      } catch (e) { netDetail = String(e); }
      push({ name: 'ネットワーク / Zoom インフラ', ok: netOk, detail: netDetail });

      setPassed(out.every((r) => r.ok));
    } catch (e) {
      setError(String(e));
      setPassed(false);
    } finally {
      try { prober?.cleanup?.(); } catch { /* noop */ }
      setRunning(false);
    }
  }

  function proceed() {
    const q = new URLSearchParams({ name, role });
    router.push(`/room/${encodeURIComponent(sessionName)}?${q.toString()}`);
  }

  return (
    <section style={{ padding: 24, maxWidth: 640 }}>
      <h1>接続テスト（Probe SDK）</h1>
      <p>名前: {name} / セッション: {sessionName} / 役割: {role}</p>
      <button data-testid="btn-start-test" onClick={start} disabled={running}>{running ? 'テスト中…' : 'テストを開始'}</button>
      {error && <p data-testid="precall-error" style={{ color: 'red' }}>エラー: {error}</p>}
      <ul data-testid="precall-rows" style={{ marginTop: 16, listStyle: 'none', paddingLeft: 0 }}>
        {rows.map((r) => (
          <li key={r.name}>{r.ok === true ? '✓ ' : r.ok === false ? '✗ ' : '… '}{r.name}{r.detail && ` — ${r.detail}`}</li>
        ))}
      </ul>
      {passed === true && <button data-testid="btn-proceed" onClick={proceed}>ルームへ進む</button>}
      {passed === false && <p data-testid="precall-failed" style={{ color: 'red' }}>接続テストに失敗しました。</p>}
    </section>
  );
}
