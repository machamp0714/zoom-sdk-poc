// Issue #1 接続テスト系 実機検証ハーネス。
//
// 目的: Zoom Video SDK 2.4.5 で
//   (1) 品質メトリクス（bitrate/loss/jitter/rtt/fps）が QoS API で実値取得できるか
//   (2) 経路診断（candidate / relayProtocol / turns:...:443 / selected pair）が
//       SDK API（getWebRTCStatsReportData）で取得できるか
//       — 生の RTCPeerConnection.getStats()（=webrtc-internals 相当）と突き合わせる
//   (3) Baseline（1人）vs Load（2人）の2段計測が再現できるか
// を、実 Zoom インフラに対して計測して JSON 成果物に落とす。
//
// 前提: `pnpm dev` を別プロセスで起動済み（既定 http://localhost:3000）。
// 実行:  node scripts/verify-connection-test.mjs
//
// 2参加者は同一 sessionName に join する。Alice=moderator(host)、Bob=panelist。
// fake media（--use-fake-device-for-media-stream）で合成映像/音声を publish する。

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SESSION = process.env.SESSION ?? `probe-${Math.floor(Date.now() / 1000)}`;
const OUT_DIR = new URL('../docs/samples/', import.meta.url);

// RTCPeerConnection を document-start で差し替え、生成された PC を window.__pcs に集める。
// SDK が getWebRTCStatsReportData で「何を見せているか」を、生 getStats の真値と比較するため。
const INIT_PATCH = () => {
  // @ts-nocheck
  window.__pcs = [];
  const Orig = window.RTCPeerConnection;
  if (!Orig) return;
  const Patched = function (...args) {
    const pc = new Orig(...args);
    window.__pcs.push(pc);
    return pc;
  };
  Patched.prototype = Orig.prototype;
  Object.getOwnPropertyNames(Orig).forEach((k) => {
    try { Patched[k] = Orig[k]; } catch { /* read-only static */ }
  });
  window.RTCPeerConnection = Patched;
  window.webkitRTCPeerConnection = Patched;
};

async function newParticipant(browser, { name, role }) {
  const context = await browser.newContext();
  await context.addInitScript(INIT_PATCH);
  const page = await context.newPage();
  page.on('console', (m) => {
    const t = m.text();
    if (/error|fail|exception/i.test(t)) console.log(`  [${name} console] ${t}`);
  });
  const url = `${BASE}/room/${encodeURIComponent(SESSION)}?name=${encodeURIComponent(name)}&role=${role}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__zoom && window.__zoom.client, { timeout: 90000 });
  return { context, page, name, role };
}

async function startMedia(p) {
  return p.page.evaluate(async () => {
    const { stream } = window.__zoom;
    const out = {};
    try { await stream.startAudio(); out.audio = 'ok'; } catch (e) { out.audio = String(e); }
    try { await stream.startVideo(); out.video = 'ok'; } catch (e) { out.video = String(e); }
    return out;
  });
}

async function subscribeStats(p) {
  return p.page.evaluate(async () => {
    const { client, stream } = window.__zoom;
    // webrtc-stats-report-data-change イベント経由でデータが来るか別途記録する
    // （sync getter getWebRTCStatsReportData() が空でも、event なら来る可能性がある）。
    window.__webrtcEvt = { count: 0, lastSize: 0, lastTypes: null, lastReport: null, err: null };
    client.on('webrtc-stats-report-data-change', (report) => {
      try {
        window.__webrtcEvt.count++;
        window.__webrtcEvt.lastSize = report && report.size != null ? report.size : (report ? Object.keys(report).length : 0);
        if (report && typeof report.forEach === 'function') {
          const types = {}; const o = {};
          report.forEach((v, k) => { types[v.type] = (types[v.type] || 0) + 1; o[k] = v; });
          window.__webrtcEvt.lastTypes = types;
          window.__webrtcEvt.lastReport = o;
        }
      } catch (e) { window.__webrtcEvt.err = String(e); }
    });
    const out = {};
    try { await stream.subscribeWebRTCStatsReportData(); out.webrtc = 'ok'; } catch (e) { out.webrtc = String(e); }
    try { await stream.subscribeVideoStatisticData(); out.video = 'ok'; } catch (e) { out.video = String(e); }
    try { await stream.subscribeAudioStatisticData(); out.audio = 'ok'; } catch (e) { out.audio = String(e); }
    return out;
  });
}

// SDK の getWebRTCStatsReportData() と 生 getStats() を両方ダンプする。
async function snapshot(p) {
  return p.page.evaluate(async () => {
    const { stream } = window.__zoom;
    // getWebRTCStatsReportData() は版により Map か plain object を返すため両対応。
    const mapToObj = (m) => {
      if (!m) return {};
      if (typeof m.forEach === 'function') { const o = {}; m.forEach((v, k) => { o[k] = v; }); return o; }
      return { ...m };
    };
    const result = {};
    // (A) Zoom SDK が公開する WebRTC 統計（sync getter）
    try {
      const g = stream.getWebRTCStatsReportData();
      result.webrtcGetterType = Object.prototype.toString.call(g);
      result.webrtcGetterSize = g && g.size != null ? g.size : (g ? Object.keys(g).length : null);
      result.webrtcReport = mapToObj(g);
    } catch (e) { result.webrtcReportErr = String(e); }
    // (A') event 経由（webrtc-stats-report-data-change）で来たデータ
    result.webrtcEvent = window.__webrtcEvt || null;
    // (B) Zoom 独自 QoS API
    try { result.videoQos = stream.getVideoStatisticData(); } catch (e) { result.videoQos = { err: String(e) }; }
    try { result.audioQos = stream.getAudioStatisticData(); } catch (e) { result.audioQos = { err: String(e) }; }
    try { result.networkQuality = stream.getNetworkQuality(); } catch (e) { result.networkQuality = { err: String(e) }; }
    // (C) 生 RTCPeerConnection.getStats()（=webrtc-internals 相当の真値）
    const raw = [];
    for (const pc of (window.__pcs || [])) {
      try {
        const r = await pc.getStats();
        const arr = [];
        r.forEach((s) => arr.push(s));
        raw.push({ iceConnectionState: pc.iceConnectionState, connectionState: pc.connectionState, stats: arr });
      } catch (e) { raw.push({ err: String(e) }); }
    }
    result.rawPeerConnections = { count: (window.__pcs || []).length, dumps: raw };
    return result;
  });
}

// statsReport の中で経路診断に効く型だけ抜き出して要約する。
function summarizeRoute(report) {
  const entries = Object.values(report || {}).filter((s) => s && typeof s === 'object');
  const byType = {};
  for (const s of entries) byType[s.type] = (byType[s.type] || 0) + 1;
  const cand = entries.filter((s) => /candidate/.test(s.type || ''));
  const pairs = entries.filter((s) => s.type === 'candidate-pair');
  const selected = pairs.filter((s) => s.selected || s.nominated || s.state === 'succeeded');
  const relay = cand.filter((s) => s.relayProtocol || s.candidateType === 'relay');
  return {
    types: byType,
    candidatePairCount: pairs.length,
    selectedPairs: selected.map((s) => ({ state: s.state, bytesSent: s.bytesSent, bytesReceived: s.bytesReceived, currentRoundTripTime: s.currentRoundTripTime, localCandidateId: s.localCandidateId, remoteCandidateId: s.remoteCandidateId })),
    relayCandidates: relay.map((s) => ({ type: s.type, candidateType: s.candidateType, relayProtocol: s.relayProtocol, protocol: s.protocol, address: s.address ?? s.ip, port: s.port, url: s.url })),
  };
}

function summarizeRawRoute(dumps) {
  const out = [];
  for (const d of dumps || []) {
    const stats = d.stats || [];
    const cand = stats.filter((s) => /candidate/.test(s.type || ''));
    const pairs = stats.filter((s) => s.type === 'candidate-pair');
    const selected = pairs.find((s) => s.nominated && s.state === 'succeeded') || pairs.find((s) => s.state === 'succeeded');
    const localId = selected?.localCandidateId;
    const remoteId = selected?.remoteCandidateId;
    const local = stats.find((s) => s.id === localId);
    const remote = stats.find((s) => s.id === remoteId);
    out.push({
      iceConnectionState: d.iceConnectionState,
      candidatePairCount: pairs.length,
      candidateCount: cand.length,
      selectedPair: selected ? {
        state: selected.state, currentRoundTripTime: selected.currentRoundTripTime,
        local: local && { candidateType: local.candidateType, protocol: local.protocol, relayProtocol: local.relayProtocol, address: local.address ?? local.ip, port: local.port, url: local.url },
        remote: remote && { candidateType: remote.candidateType, protocol: remote.protocol, address: remote.address ?? remote.ip, port: remote.port },
      } : null,
      relayCandidates: cand.filter((s) => s.candidateType === 'relay').map((s) => ({ relayProtocol: s.relayProtocol, protocol: s.protocol, address: s.address ?? s.ip, port: s.port, url: s.url })),
    });
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  console.log(`session=${SESSION} base=${BASE}`);
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const artifacts = { session: SESSION, base: BASE, sdk: '@zoom/videosdk@2.4.5', stages: {} };
  try {
    // --- Alice (host) 単独で join → 自映像 publish ---
    console.log('Alice joining (host)…');
    const alice = await newParticipant(browser, { name: 'Alice', role: 'moderator' });
    console.log('  startMedia:', await startMedia(alice));
    console.log('  subscribe:', await subscribeStats(alice));
    await sleep(8000); // ICE 確立 + 統計が流れるのを待つ

    // === BASELINE: 参加者 Alice のみ（送信のみ） ===
    console.log('Capturing BASELINE…');
    const baseline = await snapshot(alice);
    artifacts.stages.baseline = baseline;
    console.log('  webrtc route:', JSON.stringify(summarizeRoute(baseline.webrtcReport)));
    console.log('  raw route:', JSON.stringify(summarizeRawRoute(baseline.rawPeerConnections?.dumps)));

    // --- Bob (panelist) 追加 = Load。ダミー参加者として映像 publish ---
    console.log('Bob joining (panelist)…');
    const bob = await newParticipant(browser, { name: 'Bob', role: 'panelist' });
    console.log('  startMedia:', await startMedia(bob));
    await subscribeStats(bob);
    await sleep(10000); // 双方向メディア確立を待つ

    // === LOAD: Alice 視点で2人ぶんの送受信 ===
    console.log('Capturing LOAD (Alice POV)…');
    const load = await snapshot(alice);
    artifacts.stages.load = load;
    console.log('  webrtc route:', JSON.stringify(summarizeRoute(load.webrtcReport)));
    console.log('  raw route:', JSON.stringify(summarizeRawRoute(load.rawPeerConnections?.dumps)));
    console.log('  videoQos:', JSON.stringify(load.videoQos));
    console.log('  audioQos:', JSON.stringify(load.audioQos));
    console.log('  networkQuality:', JSON.stringify(load.networkQuality));

    artifacts.summary = {
      baseline: { route: summarizeRoute(baseline.webrtcReport), rawRoute: summarizeRawRoute(baseline.rawPeerConnections?.dumps) },
      load: {
        route: summarizeRoute(load.webrtcReport),
        rawRoute: summarizeRawRoute(load.rawPeerConnections?.dumps),
        videoQos: load.videoQos, audioQos: load.audioQos, networkQuality: load.networkQuality,
      },
    };
  } catch (e) {
    artifacts.fatalError = String(e?.stack || e);
    console.error('FATAL:', e);
  } finally {
    await browser.close();
  }

  const file = new URL('connection-test-samples.json', OUT_DIR);
  await writeFile(file, JSON.stringify(artifacts, null, 2));
  console.log(`\nWrote ${file.pathname}`);
  if (artifacts.fatalError) process.exitCode = 1;
}

main();
