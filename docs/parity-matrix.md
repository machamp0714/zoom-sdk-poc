# パリティ対照表（livekit-poc → Zoom Video SDK）

GH-5317 DEC-02（メディアベンダ選定）の一次資料。各行は **livekit 実装 / Zoom 実装 / ステータス / 実装コスト体感 / 備考**。
ステータス: ✅ ほぼ等価 / ⚠️ 代替あり・要注意 / 🔴 再現不可・大きな差分。

| # | 機能 | livekit 実装 | Zoom Video SDK 実装（本 POC で確定） | ステータス | 実装コスト体感 | 備考 |
|---|------|--------------|--------------------------------------|:---:|------|------|
| 1 | 参加/トークン | サーバーで `AccessToken`（room/identity/grants）署名、`<LiveKitRoom connect>` | サーバーで JWT(HS256) 署名（`tpc`/`role_type`/`user_identity`/`cloud_recording_option`）、`createClient→init→join` | ✅ | 同等 | 宣言的(LK) vs 命令的3ステップ(Zoom)。`token.ts` は jsrsasign で素直に実装 |
| 2 | 役割3種 | token の `canPublish`/`roomAdmin` grant | JWT `role_type`(1=host/0=participant) + **アプリ層**で moderator/panelist/observer | ⚠️ | やや増 | **observer の publish 禁止をトークンで表現できない**。`canBroadcast` をアプリ層で見て ControlBar を出し分け、厳格化は host 制御で担保 |
| 3 | 映像コア(D) | `useTracks`/`<GridLayout>` で宣言的描画 | `stream.attachVideo(userId, q)` が `<video-player>` を返し DOM へ append、`video-active-change`/`peer-video-state-change` で配線 | ✅ | 同等〜やや増 | track/stream の概念は近い。自己/リモートの on/off が2系統イベント |
| 4 | 画面共有・デバイス切替 | `setScreenShareEnabled` ほか | `stream.startShareScreen` / `switchCamera` / `switchMicrophone` | ✅ | 同等 | `MediaStream` 1オブジェクトに集約 |
| 5 | 品質パネル(C) | `getRTCStatsReport`@500ms → bitrate/loss/jitter/RTT | `video/audio-statistic-data-change` + `getVideo|AudioStatisticData()`（bitrate/rtt/jitter/loss/fps/解像度/bandwidth 実値）/ `network-quality-change`(0-5) | ✅ | 同等 | **訂正**: SDK 2.4.5 では bitrate/rtt/jitter/loss が **QSS なしで実値取得可**（Issue #1 実機検証, → `connection-test.md` §1）。`getWebRTCStatsReportData()` で RTP 層の標準 RTCStats も取れる。受信側 video は attach 中のみ |
| 6 | 接続テスト(C) | `ConnectionCheck` 8段階（TURN/WS/publish…） | **Probe SDK**（`startToDiagnose` 総合診断）＋ 経路診断は生 `getStats`/webrtc-internals | ⚠️ | 同等 | レポート型で段階粒度は出ない。**経路診断（candidate/relayProtocol/`turns:…:443`/selected pair）は SDK API では取れず**、生 getStats / webrtc-internals 経由（→ `connection-test.md` §2）。`lib/zoom/route-probe.ts` で要約 |
| 7 | 録画(A+B) | **サーバー** Egress 起動 → minio（filepath 自前指定） | **client** `getRecordingClient().startCloudRecording()` → Zoom クラウド → `session.recording_completed` webhook → DL → minio 転送 | ⚠️ | 差大 | **サーバー処理の重心が逆**（下記）。Zoom クラウド経由必須・**要有料アドオン**・BYOS はアカウント単位で per-call filepath 不可 |
| 8 | Webhook 検証(B) | `WebhookReceiver` | `x-zm-signature` の HMAC-SHA256（`v0:{ts}:{body}`）を自前検証 + `endpoint.url_validation` チャレンジ応答 | ✅ | 同等 | `webhook.ts` で実装・vitest 検証済み |
| 9 | 強制退出(E) | **サーバー** `RoomServiceClient.removeParticipant` | host が **client から** `client.removeUser(userId)` | ✅ | むしろ減 | **サーバー処理の重心が逆**（下記）。サーバー API 不要 |
| 10 | チャット | **ActionCable + DB**（3 階層チャネル / ロール別権限 / 履歴 / CSV / 添付 / スタンプ） | Chat client（`sendToAll`/`send`/`chat-on-message`/`sendFile`/`setPrivilege`）＋ Command channel | 🔴 | 差大 | **テキスト送受信は ✅ 動く**が、**3 階層チャネル ACL・ロール別権限・永続化・履歴・CSV は Zoom に無く自前実装に戻る**（→ `chat-verification.md`）。**推奨: チャットは ActionCable 継続・Zoom へ寄せない**（Issue #3 結論）。Command channel は録画状態通知等の揮発シグナル向き |

## サーバー処理の重心の逆転（本 POC で確定した中核的差分）

livekit と Zoom で、**サーバーが担う処理の重心が2項目で逆転**する:

| 操作 | livekit | Zoom Video SDK |
|------|---------|----------------|
| **録画開始** | サーバーが Egress を起動（能動） | **client** が `startCloudRecording`、サーバーは webhook 後処理（受動） |
| **強制退出(kick)** | サーバーが `removeParticipant`（必須） | **host client** が `removeUser`（サーバー不要） |

→ livekit は「録画・退出はサーバー権限で集中管理」。Zoom は「client(host) が直接操作し、サーバーは録画ファイルの受信・転送に特化」。
インタビューアプリの権限設計・監査ログ設計に影響する（誰がどこで操作を起動するか）。

## 実装時に判明した運用上の注意

- `@zoom/probesdk@1.0.4` は **依存 `ua-parser-js` を package.json に宣言していない**（パッケージング不備）。本 POC では `ua-parser-js` を明示追加してビルドを通した。
- Probe SDK の当初プレースホルダ API は README に従い `Prober.requestMediaDevicePermission` / `requestMediaDevices` / `startToDiagnose` / `cleanup` に確定。
- spec §2 の `app/api/recording/start`（REST 録画開始）は **client 側 `startCloudRecording` へ精緻化**（Zoom の正典）。サーバーの REST 録画開始ルートは作らず、サーバーは webhook 受信→DL→minio 転送に専念。
