# 再現不可 / 要注意リスト（実装で確定）

livekit-poc にあって Zoom Video SDK で **そのままは再現できない / 注意が要る** 項目。各項目に「実装で得た一次情報」を付す。

## 1. ✅【訂正済み】bitrate / jitter / RTT は取得**できる**（旧結論は誤り）

> 当初この項目を「🔴 取得不可（QSS プラン必須）」としていたが、**Issue #1 の実機検証（SDK 2.4.5）で誤りと判明**。
> 一次資料は [`connection-test.md`](./connection-test.md) §1、生サンプルは `docs/samples/connection-test-samples.json`。

- **livekit**: `getRTCStatsReport()` で WebRTC 標準統計（bitrate/jitter/RTT/loss）を網羅取得。
- **Zoom（実測・訂正後）**: `getVideoStatisticData()`/`getAudioStatisticData()` と `video/audio-statistic-data-change` が
  **bitrate / rtt / jitter / avg_loss / fps / 解像度 / bandwidth を実値で返す**（QSS アドオン契約なしの通常セッションで確認）。
  さらに `getWebRTCStatsReportData()`（2.3.0+）で標準 RTCStats 形（RTP 層）も取得できる。
- **一次情報**: `stats.ts` の `normalizeQos` に `bitrateKbps`（bps→kbps、audio は string も数値化）を追加。欠落時のみ `null`→`N/A`。
- **残差**: 受信（decode）側の video 指標は相手映像を `attachVideo` 中のみ非ゼロ。**真の差分は §1' へ移動**（下記）。

## 1'. 🔴 経路診断（candidate / `relayProtocol` / `turns:…:443` / selected pair）は **SDK API では不可**

- **livekit / 標準 getStats**: candidate-pair から ICE 経路を取得可能。
- **Zoom**: `getWebRTCStatsReportData()` の stats.type は **RTP 層のみ**（`candidate-pair`/`transport`/`*-candidate` を含まない）。
  → **経路診断は Zoom SDK の API からは取れない**。これが接続テスト観点での**最大の差分**。
- **代替**: 実 `RTCPeerConnection` は存在するので、生 `getStats()` / `chrome://webrtc-internals` Dump で
  `relayProtocol=tls` / `turns:…:443` / selected pair が完全に見える（→ `connection-test.md` §2-b/§3、`lib/zoom/route-probe.ts`）。

## 2. ⚠️ 接続テストの段階粒度（TURN / WebSocket / Reconnect の個別判定）

- **livekit**: `ConnectionCheck` が 8 段階を個別に success/failure 判定。
- **Zoom**: `@zoom/probesdk` の `Prober.startToDiagnose` は**総合診断レポート**（`networkDiagnosticResult` / `basicInfoEntries` / `featureEntries`）を1つ返す型。TURN/WebSocket 等の段階別合否は出ない。
- **一次情報**: precall は「デバイス権限+列挙」「総合診断」の2段に集約した。段階別の可視化が要件なら別途レポートを分解する必要がある。

## 3. ⚠️ token レベルの publish 禁止（observer）

- **livekit**: grants（`canPublish: false`）でトークンに publish 不可を埋め込める。
- **Zoom**: JWT `role_type` は host(1)/participant(0) の2値のみ。**トークン由来の publish 拒否は表現できない**。
- **一次情報**: `roles.ts` の `canBroadcast('observer') === false` を**アプリ層**で見て ControlBar を非表示にし `observer-note` を表示。厳格な publish 禁止は host の制御（`removeUser` 等）で担保する設計。

## 4. ⚠️ per-call の録画 filepath / minio endpoint 直指定

- **livekit**: Egress 起動時に出力先 filepath / S3 endpoint を per-call で指定可能。
- **Zoom**: BYOS（Bring Your Own Storage）は**アカウント単位**設定で、通話ごとの filepath 直指定は不可。
- **一次情報**: POC は「Zoom クラウドに録画 → `recording_completed` webhook → アプリが DL → `@aws-sdk/client-s3` で minio 転送」で代替。出力キーは `zoom-poc/{session}/{ts}.mp4` をアプリ側で採番。

## 5. ⚠️ 録画は有料 Cloud Recording アドオン必須

- **一次情報**: `startCloudRecording()` のボタン活性遷移までは creds で確認できるが、`recording_completed`→DL→`transferred` の end-to-end は**有料 Cloud Recording アドオン有効化が前提**（ユーザー手動）。未有効時は Zoom がエラーを返す。

## 6. 🔴 チャットの永続化 / 履歴 / CSV は Zoom Chat に無い（Issue #3）

> 一次資料は [`chat-verification.md`](./chat-verification.md)、生サンプルは `docs/samples/chat-samples.json`。

- **minedia（現行）**: ActionCable + DB。3 階層チャネル / ロール別権限 / 履歴 API / CSV / 添付 / スタンプ / 録画状態通知。
- **Zoom（実測）**: テキスト送受信（`sendToAll`/`send`）と添付（`sendFile`）は ✅ 動く。しかし
  - 🔴 **サーバ側永続化・履歴が無い**: 後から join した参加者の `getHistory()` は **0 件**（在席中に受け取った分のローカルバッファのみ）。CSV エクスポートも当然不可。
  - ⚠️ **3 階層チャネルはチャネル ACL ではなく送信側 fan-out**でしか作れない（`sendToAll` か `send(text,userId)` のみ。`resolveZoomDelivery` 参照）。秘匿性がクライアント任せになる。
  - 🔴 **ロール別権限は host/participant しか SDK が知らない**（`getReceivers()` は `isHost`/`isManager` のみ）。panelist/observer を区別できず、app-role を別途伝搬する必要がある。`setPrivilege` も `All/NoOne/EveryonePublicly` の 3 段階のみで細粒度 ACL 不可。NoOne 下の participant 送信は `OPERATION_TIMEOUT` で reject される。
  - ⚠️ content_type（text/stamp/archive_status）は Zoom に無く、アプリ層の封筒エンコードで表現する。
- **結論**: 実査チャットの中核要件（永続化・履歴・CSV・厳密な権限）ほど Zoom ネイティブでは満たせず自前実装に戻る。**チャットは ActionCable + DB 継続を推奨**（→ `chat-verification.md` 結論サマリ、`minedia/minedia-www#5317`）。

## 追加で判明（spec 外）

- ⚠️ **`@zoom/probesdk@1.0.4` の依存宣言漏れ**: `ua-parser-js` を import するが package.json に依存記載がなく、そのままでは `next build` が `Module not found` で失敗する。`ua-parser-js` を明示追加して回避。
- ⚠️ **Probe SDK の総合診断は wasm + Zoom インフラ到達性**を使うため、CI/ヘッドレス環境では実行制約がある（カメラ権限・ネットワーク前提）。Playwright 実機確認: **デバイス診断は成功（15 デバイス検出）**、`startToDiagnose` は prober.js/wasm 配信後も **Zoom インフラ outbound が要る**ためサンドボックスでは未完了。
- ⚠️ **`startToDiagnose` のアセット配信**: `prober.js` / `prober.wasm` を自前で配信し URL を渡す必要がある（空文字だと同一オリジン 404 でハング）。`@zoom/probesdk/dist` から `public/` へコピーして解決。
