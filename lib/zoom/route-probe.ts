// 経路診断（webrtc-internals 同等）のサマライザ。
//
// Zoom Video SDK の getWebRTCStatsReportData() は ICE/candidate を含まないため（→ docs/connection-test.md §2-a）、
// 経路診断は生 RTCPeerConnection.getStats() の結果から組み立てる。本関数はその純関数部分。
//
// 入力: getStats() を配列化したもの（`const a=[]; report.forEach(s=>a.push(s)); a`）。

export interface RouteCandidate {
  candidateType?: string; // 'host' | 'srflx' | 'relay' | 'prflx'
  protocol?: string; // 'udp' | 'tcp'
  relayProtocol?: string; // relay の場合の上流: 'udp' | 'tcp' | 'tls'
  address?: string;
  port?: number;
  url?: string; // 例: turns:turnsjc01.sjc.zoom.us:443?transport=tcp
}

export interface SelectedRoute {
  connected: boolean;
  rttMs: number | null;
  local: RouteCandidate | null;
  remote: RouteCandidate | null;
  /** selected pair の local が TURN/TLS 経由かつ :443（制限ネットワーク退避の指標） */
  viaTurnTls443: boolean;
  /** レポート内の全 relay candidate（TURN サーバ一覧の把握用） */
  relayCandidates: RouteCandidate[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RawStat = Record<string, any>;

const pickCandidate = (s: RawStat | undefined): RouteCandidate | null =>
  s
    ? {
        candidateType: s.candidateType,
        protocol: s.protocol,
        relayProtocol: s.relayProtocol,
        address: s.address ?? s.ip,
        port: s.port,
        url: s.url,
      }
    : null;

export function summarizeSelectedRoute(stats: RawStat[]): SelectedRoute {
  const byId = new Map(stats.map((s) => [s.id, s]));
  const pairs = stats.filter((s) => s.type === 'candidate-pair');
  const selected =
    pairs.find((s) => s.nominated && s.state === 'succeeded') ??
    pairs.find((s) => s.state === 'succeeded') ??
    null;

  const relayCandidates = stats
    .filter((s) => /candidate$/.test(s.type ?? '') && s.candidateType === 'relay')
    .map((s) => pickCandidate(s)!)
    .filter(Boolean);

  if (!selected) {
    return { connected: false, rttMs: null, local: null, remote: null, viaTurnTls443: false, relayCandidates };
  }

  const local = pickCandidate(byId.get(selected.localCandidateId));
  const remote = pickCandidate(byId.get(selected.remoteCandidateId));
  const rttMs = selected.currentRoundTripTime != null ? selected.currentRoundTripTime * 1000 : null;
  const viaTurnTls443 =
    local?.candidateType === 'relay' &&
    local.relayProtocol === 'tls' &&
    !!local.url &&
    /:443(\b|\?)/.test(local.url);

  return { connected: true, rttMs, local, remote, viaTurnTls443: !!viaTurnTls443, relayCandidates };
}

// 複数 PC（音声/映像など）の要約から UI に出す代表 1 本を選ぶ。
// connected かつ local 解決済みを優先し、その中で TURN/TLS/443 を最優先（経路退避が一番の関心事のため）。
export function pickPrimaryRoute(routes: SelectedRoute[]): SelectedRoute | null {
  const connected = routes.filter((r) => r.connected && r.local);
  if (connected.length === 0) return null;
  return connected.find((r) => r.viaTurnTls443) ?? connected[0];
}
