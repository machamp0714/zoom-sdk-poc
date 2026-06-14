# 接続テスト系 検証結果（Issue #1）

**対象**: `@zoom/videosdk@2.4.5` ／ Chromium（Playwright, fake media）／ 実 Zoom インフラ
**検証日**: 2026-06-14
**再現方法**: `pnpm dev` 起動後 `node scripts/verify-connection-test.mjs`（2 参加者を同一セッションへ join し計測）
**生サンプル**: [`docs/samples/connection-test-samples.json`](./samples/connection-test-samples.json)

> ⚠️ 本検証で、初期増分の `cannot-reproduce.md` / `parity-matrix.md` にあった
> 「bitrate / RTT / jitter は取得不可（QSS プラン必須）」という結論が **SDK 2.4.5 では誤り**
> であることが判明した。該当箇所は両ファイルで訂正済み（本書が一次資料）。

---

## 結論サマリ

| Issue #1 の問い | 結論 | 取得経路 |
|---|:---:|---|
| 品質メトリクス（bitrate / loss / jitter / RTT / fps）を QoS API で取得できるか | ✅ **取得可** | `getVideoStatisticData()` / `getAudioStatisticData()` ＋ `*-statistic-data-change` |
| webrtc-internals 同等（candidate / `relayProtocol` / `turns:…:443` / selected pair）を **SDK API** で取得できるか | 🔴 **不可** | SDK API の WebRTC 統計は **RTP 層のみ**。ICE/candidate/transport を含まない |
| 同上を **代替手段** で取得できるか | ✅ **取得可** | 生 `RTCPeerConnection.getStats()` ／ `chrome://webrtc-internals` Dump |
| Baseline vs Load 2 段計測を再現できるか | ✅ **再現可** | 2 つ目の参加者（ダミー）を同一セッションへ join（手順は下記） |

要点: **品質計測は SDK だけで minedia 同等が取れる。経路診断（TURN/TLS/443 の可視化）だけは SDK API では取れず、生 getStats / webrtc-internals に頼る。**

---

## 1. 品質メトリクス（minedia 同等の再現）— ✅ 取得可

### 1-a. Zoom 独自 QoS API（`getVideoStatisticData` / `getAudioStatisticData`）

Load 計測（Alice 視点、実測値）:

```jsonc
// stream.getVideoStatisticData()
"encode": { "bitrate": 154962, "width": 640, "height": 360, "fps": 16,
            "rtt": 132, "jitter": 3, "avg_loss": 0, "max_loss": 0, "bandwidth": 2028901 }
// stream.getAudioStatisticData()
"encode": { "bitrate": "21441.0", "rtt": 111, "jitter": 0, "avg_loss": 0, "sample_rate": 48 }
"decode": { "bitrate": "21321.4", "rtt": 109, "jitter": 11, "avg_loss": 0, "sample_rate": 48 }
// stream.getNetworkQuality()
{ "uplink": 5, "downlink": -1 }   // 0,1=bad / 2=normal / 3-5=good / -1=データなし
```

→ minedia-www（OpenTok ConnectionStats）の **bitrate / packetLoss / fps / 解像度 / RTT** はすべて対応フィールドあり。
**QSS（Quality of Service Subscription）アドオン契約なしの通常セッションで実値が流れる**ことを確認。

minedia 指標 ↔ Zoom フィールドの対応:

| minedia / 標準 RTCStats | Zoom `VideoQosData` / `AudioQosData` | 備考 |
|---|---|---|
| bitrate (bps) | `bitrate` | video=エンコード/デコード別。audio は文字列で返る版あり→数値化要 |
| packet loss | `avg_loss`（0..1）/ `max_loss` | `*100` で % 化（`normalizeQos`） |
| jitter (ms) | `jitter` | |
| RTT (ms) | `rtt` | |
| fps | `fps`（video） | |
| resolution | `width` / `height`（video） | |
| 帯域 | `bandwidth`（bps） | |

> 注意:
> - **decode（受信）側の video 指標は、相手映像を実際に attach/subscribe している時のみ非ゼロ**になる。
>   本ハーネスは送信のみ検証のため decode の `width/height/fps` は 0（`networkQuality.downlink` も -1）。
>   受信品質を測るには `stream.attachVideo(remoteUserId, …)` で描画中である必要がある。
> - audio `bitrate` が string 型で返るケースがあるため `Number()` 正規化を推奨。

### 1-b. もう一つの経路: `getWebRTCStatsReportData()` / `webrtc-stats-report-data-change`（2.3.0+）

標準 `RTCStatsReport` 形（`Map`/object）で **RTP 層**の統計が流れる。実測:

```
outbound-rtp  video  { bytesSent: 336896, jitter: 3, roundTripTime: 132, framesPerSecond: 72 }
outbound-rtp  audio  { bytesSent: 88547 }
inbound-rtp   audio  { bytesReceived: 26960, jitter: 0.011, packetsLost: 0 }
remote-inbound-rtp audio { roundTripTime: 0.1108, jitter: 0.000145, packetsLost: 0 }
remote-outbound-rtp audio { bytesSent: 17714 }
media-source audio {}
```

`bytesSent/bytesReceived` の差分から bitrate、`remote-inbound-rtp.roundTripTime` から RTT、`packetsLost`/`jitter` も取得可能。
**標準 RTCStats 形が欲しい場合はこちらが使える**（minedia の `getRTCStatsReport` に最も近い）。

---

## 2. 経路診断（webrtc-internals 同等）— 🔴 SDK API では不可 / ✅ 生 getStats では可

### 2-a. SDK API では取得不可（実測で確定）

`getWebRTCStatsReportData()` / `webrtc-stats-report-data-change` が返すレポートの **stats.type は RTP 層に限られる**:

```
{ "outbound-rtp": 2, "remote-inbound-rtp": 1, "media-source": 1, "inbound-rtp": 1, "remote-outbound-rtp": 1 }
```

→ **`candidate-pair` / `transport` / `local-candidate` / `remote-candidate` を一切含まない**（baseline・load・複数回とも `false`）。
公式 d.ts のコメントは「Network: `candidate-pair`, `transport` を含む」と記すが、**2.4.5 実機では含まれない**。
したがって **candidate / `relayProtocol` / `turns:…:443` / selected pair は Zoom SDK の API からは取得できない**。

### 2-b. 生 `RTCPeerConnection.getStats()`（= webrtc-internals）では完全に取得可

Zoom Web SDK は実 `RTCPeerConnection` を生成しており（本ハーネスは constructor を document-start で
フックして捕捉）、その `getStats()` には ICE 情報がすべて出る。Load 計測の selected pair 実測:

```jsonc
"selectedPair": {
  "state": "succeeded",
  "currentRoundTripTime": 0.111,                  // 111ms（TURN/TLS リレー経由）
  "local":  { "candidateType": "relay", "protocol": "udp", "relayProtocol": "tls",
              "address": "144.195.27.221", "port": 52833,
              "url": "turns:turnsjc01.sjc.zoom.us:443?transport=tcp" },
  "remote": { "candidateType": "host", "protocol": "udp",
              "address": "144.195.73.78", "port": 8803 }    // Zoom メディアサーバ
}
// 観測された relay candidate（全て TURN/TLS/443）:
//   turns:turnsjc01.sjc.zoom.us:443?transport=tcp  relayProtocol=tls
//   turns:turnsjc02.sjc.zoom.us:443?transport=tcp  relayProtocol=tls
```

→ **`relayProtocol=tls` / `turns:…:443` / selected pair / RTT** がそのまま見える。
別途の実機検証（UDP 遮断・443-only）で確認済みの「Zoom は TURN/TLS/443 へ退避」も、この経路で**アプリから可視化できる**。
（このサンプルは無制限ネットワークだが、Zoom Web SDK は既定で `turns:…:443?transport=tcp` の relay を選択していた。）

### 2-c. 取得できる stats.type（生 getStats、参考）

```
media-playout, certificate, codec, candidate-pair, local-candidate, remote-candidate,
outbound-rtp, peer-connection, remote-inbound-rtp, media-source, transport, inbound-rtp, remote-outbound-rtp
```

---

## 3. webrtc-internals Dump の回収手順（SOP）

経路診断は SDK API で取れないため、以下のいずれかで回収する。

### 3-a. 手動（chrome://webrtc-internals → Create Dump）

1. セッション参加に使う Chrome の **別タブ**で `chrome://webrtc-internals` を開く（参加前に開いておく）。
2. アプリで通話に join し、カメラ/マイクを on にする。
3. webrtc-internals に各 `RTCPeerConnection` が現れる。`candidate-pair (selected)` を展開し
   `relayProtocol` / `*-candidate` の `url`・`address:port` を確認。
4. 上部の **[Create Dump] → Download the PeerConnection updates and stats data** で JSON を保存。
5. 制限ネットワーク再現時は、この手順で `turns:…:443` 退避が記録される。

> Tips: 開始前に **[Read stats From: Standardized (promise-based) getStats]** を選んでおくと
> 標準フォーマット（`relayProtocol` 等）で記録される。

### 3-b. 自動 / プログラム的（推奨・本リポジトリに同梱）

`RTCPeerConnection` を document-start でラップして定期 `getStats()` を収集する方式。
chrome://webrtc-internals を開かずに CI / ヘッドレスでも回収できる。

- 実装: [`scripts/verify-connection-test.mjs`](../scripts/verify-connection-test.mjs)（`INIT_PATCH` が constructor をフック）
- 経路サマライザ（純関数・テスト済み）: [`lib/zoom/route-probe.ts`](../lib/zoom/route-probe.ts) … `summarizeSelectedRoute(rawStatsArray)`
- これを本番アプリに組み込めば「接続テスト時に selected pair / relayProtocol / turns:443 をレポート」できる。

> ⚠️ **制約**: JS からの constructor フックは **メインスレッドで生成された PC のみ**捕捉できる。
> cross-origin isolation（SharedArrayBuffer 多スレッド）構成では PC が Worker 側に居ることがあり、
> その場合は JS フックでは見えない。`chrome://webrtc-internals` はレンダラ全体（Worker 含む）を
> 捕捉するため、**確実性が要るなら 3-a を併用**する。本検証環境（COOP/COEP 無し）ではメインスレッドで
> 生成され、3-b で全 PC を捕捉できた。

---

## 4. Baseline vs Load 2 段計測の再現

minedia の「無負荷 → 負荷」2 段計測は Zoom でも再現できる。**負荷＝ダミー参加者の追加**で作る。

- **Baseline**: 計測対象（Alice）のみが join し自映像を publish。送信のみの統計を取得。
- **Load**: 2 人目（Bob）を**同一 `sessionName`** に join させ映像を publish → 双方向メディアが確立した状態で計測。
- ダミー参加者の作り方:
  - 本ハーネスのように **2 つ目のブラウザ context をヘッドレス + fake media** で join（CI 向き）。
  - もしくは別端末/別タブで同じセッションに入る（手動）。
  - トークンは同一 `sessionName` で role を変えて `/api/token` から発行（Alice=moderator/host, Bob=panelist）。
- 実装: `scripts/verify-connection-test.mjs` が baseline→Bob join→load の順で 2 スナップショットを取得。

> 補足: より強い負荷をかけるなら fake media を高解像度にする、参加者数を増やす、
> `stream.attachVideo` で受信描画を有効化して decode 統計も測る、等。

---

## 5. 取得不可時の代替（整理）

| 用途 | 一次手段 | 代替 |
|---|---|---|
| 品質指標（bitrate/loss/jitter/rtt/fps） | SDK QoS API（§1） | — （SDK だけで足りる） |
| 経路診断（candidate/relayProtocol/turns:443/selected pair） | **生 getStats / webrtc-internals**（§2-b, §3） | — （SDK API は不可） |
| 事後・集計の品質分析 | Zoom **Dashboard**（Web SDK ダッシュボード） | Dashboard REST API（サーバー側、セッション単位の集計。per-connection の ICE 詳細は出ない） |

---

## 付録: minedia-www（OpenTok）との対照（接続テスト観点）

| 観点 | minedia-www | Zoom Video SDK | 判定 |
|---|---|---|---|
| 品質メトリクス | `getRTCStatsReport` / publisher・subscriber stats | `getVideoStatisticData`/`getAudioStatisticData`（実値） | ✅ 同等 |
| 標準 RTCStats 形 | あり | `getWebRTCStatsReportData()`（RTP 層のみ） | ⚠️ RTP 層は同等、ICE 層なし |
| 経路診断（ICE/TURN/relay） | getStats の candidate から取得 | **SDK API では不可**／生 getStats・webrtc-internals では可 | 🔴 SDK API 差分（代替で吸収可） |
| 2 段計測（負荷） | 可 | ダミー参加者追加で可 | ✅ 同等 |
