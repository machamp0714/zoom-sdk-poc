'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// 経路診断を UI に出すためのブラウザ側ブリッジ。
//
// Zoom SDK は内部の RTCPeerConnection を公開しないため（→ docs/connection-test.md §2-a）、
// SDK ロード前に window.RTCPeerConnection をラップして生成 PC を捕捉し、その getStats() から
// 経路を組み立てる。純粋な要約ロジックは route-probe.ts（テスト済み）に委譲する。
//
// 制約: メインスレッドで生成された PC のみ捕捉できる。Worker 側生成の構成では
// chrome://webrtc-internals を併用する（→ docs/connection-test.md §3-b）。
import { summarizeSelectedRoute, pickPrimaryRoute, type SelectedRoute } from './route-probe';

const STORE = '__zoomCapturedPCs__';
const FLAG = '__zoomPcPatched__';
// typeof globalThis を含めること。RTCPeerConnection は Window interface ではなく
// グローバル宣言（globalThis）側にあるため、Window のみだと w.RTCPeerConnection が解決しない。
type CaptureWin = Window & typeof globalThis & { [STORE]?: RTCPeerConnection[]; [FLAG]?: boolean };

// SDK の動的 import より前に呼ぶこと。多重適用は冪等にスキップする。
export function installPeerConnectionCapture(): void {
  if (typeof window === 'undefined') return;
  const w = window as CaptureWin;
  if (w[FLAG]) return;
  const Orig = w.RTCPeerConnection;
  if (!Orig) return;
  w[STORE] = [];
  const Patched = function (this: unknown, ...args: any[]) {
    const pc = new (Orig as any)(...args);
    w[STORE]!.push(pc);
    return pc;
  } as any;
  Patched.prototype = Orig.prototype;
  Object.getOwnPropertyNames(Orig).forEach((k) => {
    try { Patched[k] = (Orig as any)[k]; } catch { /* read-only static */ }
  });
  w.RTCPeerConnection = Patched;
  (w as any).webkitRTCPeerConnection = Patched;
  w[FLAG] = true;
}

function captured(): RTCPeerConnection[] {
  if (typeof window === 'undefined') return [];
  return (window as CaptureWin)[STORE] ?? [];
}

// 捕捉した各 PC に getStats() を実行し、代表となる経路サマリを返す。
export async function probeSelectedRoute(): Promise<SelectedRoute | null> {
  const routes: SelectedRoute[] = [];
  for (const pc of captured()) {
    try {
      const report = await pc.getStats();
      const arr: any[] = [];
      report.forEach((s) => arr.push(s));
      routes.push(summarizeSelectedRoute(arr));
    } catch { /* closed/失効した PC は無視 */ }
  }
  return pickPrimaryRoute(routes);
}
