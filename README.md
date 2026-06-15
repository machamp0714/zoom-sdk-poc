# zoom-sdk-poc

livekit-poc を **Zoom Video SDK** で 1:1 再現し、**LiveKit vs Zoom SDK の実装容易性比較**の一次資料を作る POC（GH-5317 DEC-02）。

成果物:
- 動くアプリ（Next.js App Router）
- 増分ごとの解説: [`docs/increment-0.md`](docs/increment-0.md) … [`docs/increment-4.md`](docs/increment-4.md)
- **パリティ対照表**: [`docs/parity-matrix.md`](docs/parity-matrix.md)
- **再現不可リスト**: [`docs/cannot-reproduce.md`](docs/cannot-reproduce.md)
- **接続テスト検証（Issue #1）**: [`docs/connection-test.md`](docs/connection-test.md)
- **チャット検証（Issue #3）**: [`docs/chat-verification.md`](docs/chat-verification.md)

## アーキテクチャ

- 純ロジック（JWT署名・ロール・統計正規化・録画ストア・webhook署名）は `lib/zoom/` に分離し **vitest で TDD**。
- 映像/SDK 統合・UI は `app/room/[sessionName]/` の React コンポーネント。
- サーバー処理は Next.js Route Handler（token 署名 / webhook 受信→minio 転送 / 録画ステータス）。

```
app/
  page.tsx                       ロビー
  precall/                       Probe SDK 接続テスト
  room/[sessionName]/            ルーム（VideoGrid/ControlBar/QualityPanel/RecordingControls/ModeratorControls）
  api/token/                     Video SDK JWT 署名
  api/webhooks/zoom/             署名検証 → DL → minio 転送
  api/recording/[sessionName]/   録画ステータス取得
lib/zoom/                        roles / token / stats / recording-store / webhook（+ *.test.ts）
```

## 必要な環境変数（`.env.local`）

| 変数 | 用途 |
|------|------|
| `ZOOM_SDK_KEY` / `ZOOM_SDK_SECRET` | Video SDK JWT 署名（`/api/token`） |
| `ZOOM_WEBHOOK_SECRET_TOKEN` | webhook 署名検証 / URL 検証チャレンジ |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_REGION` | minio（S3互換）転送先 |
| `S3_ACCESS_KEY` / `S3_SECRET` / `S3_FORCE_PATH_STYLE` | minio 認証 |

ローカル minio を使う場合の例: `S3_ENDPOINT=http://localhost:9000` / `S3_ACCESS_KEY=minioadmin` / `S3_SECRET=minioadmin` / `S3_FORCE_PATH_STYLE=true`。

## ユーザーの手動タスク（前提）

1. **Zoom Video SDK アカウント + SDK key/secret 発行**（→ `.env.local`）。
2. **Cloud Recording 有料アドオン有効化**（録画 end-to-end に必須）。
3. **Zoom App Marketplace で webhook エンドポイント登録 + secret token**（`session.recording_completed` / `endpoint.url_validation`）。
4. ローカル webhook 公開用の **`cloudflared` トンネル**（Zoom からローカルへ到達させる）。

## セットアップ & 起動

```bash
pnpm install
cp .env.local .env.local.bak   # 値を埋める（上表参照）
docker compose up -d minio createbucket   # minio + バケット作成
pnpm dev                                   # http://localhost:3000
```

## テスト

```bash
pnpm test       # 純ロジック（roles/token/stats/recording-store/webhook）18 件
pnpm build      # 全ルート/コンポーネントの型・コンパイル検証
```

## 各増分の確認方法

| 増分 | 確認内容 | creds 要否 |
|------|----------|:---:|
| 0 ロビー+join | `/` でフォーム入力→`/precall` 遷移 / `/room/...` で参加者数 | join は要 |
| 1 映像コア | 3役割で相互映像、observer は視聴のみ、共有/切替 | 要 |
| 2 接続テスト+品質 | `/precall` で診断、ルームの品質パネル | デバイス/網テストは不要・品質実値は要 |
| 3 録画 | host が録画開始→webhook→minio。`transferred` 表示 | 要 + **有料アドオン** |
| 4 強制退出 | host が `removeUser` で他参加者を退出 | 要（2参加者） |
| チャット(Issue #3) | ルームの `chat-panel` で送受信。`pnpm verify:chat` で実機 2〜3 名検証 → `docs/samples/chat-samples.json` | 要（2参加者） |

### creds 設定後の live 検証（Playwright MCP / 手動）

カメラ無し環境では Chrome のフェイクメディア（`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`）を使う。

- 2 タブで `/room/interview-poc?name=alice&role=moderator` と `...?name=bob&role=panelist` を開き参加者数=2 を確認。
- moderator タブで `recording-controls` / `moderator-controls` が出ること、panelist/observer では出ないことを確認。
- 録画 end-to-end: `docker compose ... mc ls local/zoom-poc-recordings` で minio 反映を確認（有料アドオン有効時）。
- webhook URL 検証の疎通:
  ```bash
  curl -XPOST localhost:3000/api/webhooks/zoom \
    -H 'Content-Type: application/json' \
    -d '{"event":"endpoint.url_validation","payload":{"plainToken":"abc"}}'
  # → {"plainToken":"abc","encryptedToken":"<64hex>"}  （要 ZOOM_WEBHOOK_SECRET_TOKEN）
  ```

## スコープ外（YAGNI）

本物の認証 / Ruby 側実装 / クロスサブドメイン認証 / 本番デプロイ・CI・E2E。
