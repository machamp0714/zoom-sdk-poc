# 増分1 ― クラスタD: 映像コア

## ゴール
3 役割で参加、相互に映像・音声。observer は視聴のみ。画面共有・デバイス切替が動く。

## Zoom の stream/track モデル vs LiveKit `useTracks`

| 観点 | LiveKit | Zoom Video SDK |
| --- | --- | --- |
| 映像の取得 | `useTracks([Track.Source.Camera])` が Track 配列を返し、`<VideoTrack>` で宣言的に描画 | `stream.attachVideo(userId, quality)` が `<video-player>` 要素を返し、DOM に手で append（命令的） |
| 自己/リモートの区別 | Track の `participant.isLocal` で判定 | `getCurrentUserInfo().userId` と各 `userId` を突き合わせ |
| on/off の検知 | Track の subscribe/unsubscribe イベント | `video-active-change`（自己含む）/ `peer-video-state-change`（リモート）の2系統イベント |
| 1メソッドの責務 | Track 単位（音声/映像/画面共有が別 Track） | `MediaStream` 1オブジェクトに `startVideo/startAudio/startShareScreen/switchCamera` が集約 |

`MediaStream` は `client.getMediaStream()` で join 後に取得する単一オブジェクト。映像・音声・画面共有・デバイス切替の操作がすべてここに集まる点が、Track を疎結合に扱う LiveKit と対照的。

## observer をアプリ層で担保する設計

Zoom の JWT `role_type` は **host(1) / participant(0)** の 2 値のみで、「視聴のみ（publish 不可）」を**トークンでは表現できない**。
そのため observer は:
- `roleTypeFor('observer') === 0`（participant として join）
- `canBroadcast('observer') === false` を**アプリ層**で見て、`RoomBody` が `ControlBar` を描画せず `observer-note` を表示
- 厳密な publish 禁止が必要なら host 側の制御（`removeUser` 等）で担保

LiveKit は grants（`canPublish: false`）でトークンに能力を埋め込めるため、ここはサーバー権限 vs アプリ規約の設計差になる（→ parity-matrix）。

## 検証メモ
- 室内 UI（VideoGrid / ControlBar / observer-note）は **join 成功後にのみ**描画される（`RoomClient` が `status==='joined'` で `RoomBody` を出す）。join には有効な SDK creds が必要。
- creds 未設定では room sub-UI を live で検証不可。コードの静的検証は `next build`（型・import）で担保し、live 検証（映像セル・カメラON・leave 遷移）は creds 設定後に Playwright/手動で行う（README 参照）。
