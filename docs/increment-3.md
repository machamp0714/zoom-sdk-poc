# 増分3 ― クラスタA+B: 録画パイプライン

## ゴール
host が録画開始 → Zoom クラウド → `session.recording_completed` webhook 検知 → DL → minio 転送まで疎通。

## サーバー処理の重心が LiveKit と逆転する点（最重要の比較材料）

| 観点 | LiveKit | Zoom Video SDK |
| --- | --- | --- |
| 録画の開始 | **サーバー側** Egress API（`startRoomCompositeEgress` 等）をアプリサーバーが叩く | **client 側** `client.getRecordingClient().startCloudRecording()` が正典。サーバーは開始に関与しない |
| 録画の保存先 | Egress が直接 S3/MinIO 等へ出力（BYOS をサーバーが指定） | Zoom クラウドに保存。**BYOS は制約あり**、POC では webhook 後にアプリが DL→MinIO 転送 |
| アプリサーバーの役割 | 録画の起動と保存先指定（能動） | webhook 受信 → ファイル DL → MinIO 転送（受動） |

→ LiveKit は「サーバーが録画を起動」、Zoom は「client が録画を起動・サーバーは後処理」。**サーバー処理の重心が逆**（kick と同型の逆転 → parity-matrix）。

## webhook → DL → MinIO 転送

1. Zoom が `session.recording_completed` を POST。署名は `v0:{ts}:{rawBody}` の HMAC-SHA256。
2. `endpoint.url_validation` は**署名検証前**に `urlValidationResponse(secret, plainToken)` で応答（登録時のチャレンジ）。
3. `recording_files` から MP4 を選び、`download_token`（トップレベル payload）を `?access_token=` で付与して DL。
4. `@aws-sdk/client-s3` の `PutObjectCommand` で MinIO（S3 互換, `forcePathStyle`）へ転送。
5. ステータスはインメモリ `recording-store` に保持し、`/api/recording/[sessionName]` で polling。

## 検証メモ
- 署名検証 / url_validation / store は vitest で検証済み。
- url_validation 疎通: `ZOOM_WEBHOOK_SECRET_TOKEN` を設定し
  `curl -XPOST localhost:3000/api/webhooks/zoom -d '{"event":"endpoint.url_validation","payload":{"plainToken":"abc"}}'`
  → `{"plainToken":"abc","encryptedToken":"<64hex>"}`。
- MinIO 反映の手動確認: `docker compose up -d minio createbucket` 後、転送が起きたら
  `docker compose run --rm createbucket mc ls local/zoom-poc-recordings`（または mc クライアントで）。
- **録画開始の end-to-end（`transferred` まで）は有料 Cloud Recording アドオン必須**。ボタンの活性遷移までは creds で確認でき、`transferred` 到達は有料プラン有効化後にユーザー手動で再検証する。
