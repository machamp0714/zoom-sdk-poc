'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Role } from '@/lib/zoom/roles';
import { clearStaleProbeModule } from '@/lib/zoom/probe-module';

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
        // 前回ロード時に prober.js が作った非設定可能な window.Module が残っていると、
        // SDK 内部の `delete window.Module`（strict mode）が TypeError を投げる。
        // 値を falsy に落として SDK の delete 分岐をスキップさせる。詳細は probe-module.ts。
        clearStaleProbeModule();
        // prober.js / prober.wasm は public/ から配信（@zoom/probesdk/dist からコピー）。
        // 空文字を渡すと同一オリジンの /prober.js を 404 で取りに行き診断がハングする。
        //
        // probeDuration は SDK 内部で Math.max(120000, x) にクランプされ最低2分になる
        // （= ここで値を渡しても効かない）。短縮するには公式が示す stopToDiagnose で
        // 早期打ち切りし、その時点までのデータでレポートを生成させる。
        const diagnose = prober.startToDiagnose(
          '/prober.js', '/prober.wasm',
          { connectTimeout: 15000, domain: 'zoom.us' },
          () => {},
        );
        // 15秒で打ち切る。startToDiagnose の Promise は stopToDiagnose が発火する
        // onReportObserver で resolve されるため、diagnose をそのまま await すればよい。
        const stopTimer = setTimeout(() => { prober.stopToDiagnose?.(); }, 15000);
        let report: any;
        try {
          report = await diagnose;
        } finally {
          clearTimeout(stopTimer);
        }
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
      <button data-testid="btn-skip-test" onClick={proceed} disabled={running} style={{ marginLeft: 8 }}>テストせずに入室</button>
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
