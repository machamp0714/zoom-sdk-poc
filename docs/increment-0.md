# 増分0 ― Zoom Video SDK 足場

## ゴール
2 タブで同一セッションに参加でき、参加者数が見える。ロール3種の JWT を Route Handler で署名できる。

## フロー: ロビー → token → join

```
[ロビー /app/page.tsx]
  name / sessionName / role を入力
        │ submit
        ▼
[/precall?...]  ← 接続テスト（増分2で実装）
        │ proceed
        ▼
[/room/[sessionName]?name=&role=]
   RoomClient (client component)
     1. POST /api/token  → { token, sdk_key, session_name, role }
     2. ZoomVideo.createClient()
     3. client.init('en-US', 'Global', { patchJsMedia: true })
     4. client.join(session_name, token, name)
     5. getAllUser().length で参加者数を表示
```

## `ZoomVideo.createClient / init / join` の役割

| API | 役割 |
| --- | --- |
| `ZoomVideo.createClient()` | セッションごとのクライアントインスタンス生成（シングルトン的に1つ） |
| `client.init(lang, dependentAssetsPath, opts)` | WASM/メディアエンジンの初期化。`patchJsMedia: true` で SharedArrayBuffer 非対応環境向けパッチを当てる |
| `client.join(topic, token, userName)` | JWT(`token`) の `tpc` と一致する `topic` に参加。成功で `connection-change: Connected` |

## LiveKit との対比

| 観点 | LiveKit (livekit-poc) | Zoom Video SDK |
| --- | --- | --- |
| 参加の宣言 | `<LiveKitRoom serverUrl token connect>` で宣言的に接続 | `createClient()` → `init()` → `join()` の命令的 3 ステップ |
| トークン | サーバーで AccessToken 署名（room/identity/grants） | サーバーで JWT 署名（`tpc`/`role_type`/`user_identity`/`cloud_recording_option`） |
| ロール表現 | grants（canPublish 等）でトークンに能力を埋め込む | `role_type` は 0/1 のみ。observer の「視聴のみ」はトークンで表現できず**アプリ層 + host 制御**で担保（→ parity-matrix） |
| 初期化 | React Context が内部で接続を管理 | アプリが client ライフサイクル（init/join/leave）を明示管理 |

## 検証メモ
- 純ロジック（`roles` / `token`）は vitest で検証済み（`pnpm test`）。
- 実 join（参加者数=2）は **有効な SDK key/secret（`.env.local`）が前提**。未設定時は `/api/token` が 500 を返し RoomClient は `room-error` を表示する。creds 設定後にユーザー手動 or Playwright で再検証する（README 参照）。
