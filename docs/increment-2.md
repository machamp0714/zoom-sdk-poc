# 増分2 ― クラスタC: 接続テスト + 品質パネル（★最も不確実）

## ゴール
`/precall` で Probe SDK 診断 → 合否でルーム遷移をゲート。ルームで品質統計を表示。

## Probe SDK 実 API（実装で確定）

`@zoom/probesdk@1.0.4` を使用。当初プレースホルダだった API は README に従い以下へ確定:

| 用途 | 実 API |
| --- | --- |
| インスタンス | `new Prober()` |
| デバイス権限 | `requestMediaDevicePermission({ audio, video })` → `{ stream, error }` |
| デバイス列挙 | `requestMediaDevices()` → `{ error, devices }` |
| 総合診断（ネットワーク+Zoom インフラ） | `startToDiagnose(jsUrl, wasmUrl, config, statsCb)` → `{ networkDiagnosticResult, basicInfoEntries, featureEntries }` |
| 中断 / 後始末 | `stopToDiagnose()` / `cleanup()` |

precall は 2 段に集約した: **(1) デバイス権限+列挙**、**(2) `startToDiagnose` による総合診断**。当初計画の「ネットワーク」「Zoom サーバー接続」は Probe SDK では `startToDiagnose` の単一レポートにまとまるため統合した（→ parity-matrix の粒度差）。

## LiveKit `ConnectionCheck` との粒度差

| 観点 | LiveKit `ConnectionCheck` | Zoom Probe SDK |
| --- | --- | --- |
| 範囲 | WebSocket/WebRTC/TURN 到達性・公開/購読の成否を段階チェック | デバイス権限・メディア診断・ネットワーク帯域・Zoom インフラ到達性の総合診断（wasm プローブ） |
| 粒度 | チェック項目ごとに success/failure | `startToDiagnose` が1レポートに集約（`networkDiagnosticResult` 他） |
| 認証 | 実トークンで実 SFU に接続して検査 | SDK 認証なしでもインフラ診断は実行しうる（デバイス/ネットワークは creds 非依存） |

## 品質パネルの取得可能指標差

`video/audio-statistic-data-change` と `network-quality-change` を購読。ただし提供フィールドは SDK バージョン依存で、**bitrate / RTT / jitter は欠落しうる**（LiveKit の標準 `RTCStatsReport` は網羅的）。欠落値は UI で `N/A` 表示にフォールバックする（→ cannot-reproduce.md）。

## 検証メモ
- 統計正規化（`normalizeQos` / `networkLabel`）は vitest で検証済み。
- precall のデバイス/ネットワーク診断は **creds 非依存**でブラウザ実行しうる（カメラ権限が要る）。`quality-panel` の実値は join 後にのみ流れる（creds 必須）。
