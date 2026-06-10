# 増分4 ― クラスタE: 強制退出

## ゴール
host が他参加者を client から退出させられる。

## Zoom は client 側 `removeUser` で完結 / LiveKit はサーバー API 必須

| 観点 | LiveKit | Zoom Video SDK |
| --- | --- | --- |
| 強制退出 API | **サーバー** `RoomServiceClient.removeParticipant(room, identity)` を要する。client から直接は不可 | **client 側** `client.removeUser(userId)` を host が呼ぶだけで完結 |
| 必要な権限 | サーバー API キー（roomAdmin grant） | host の JWT（`role_type: 1`）で client から実行 |
| アプリサーバーの関与 | 必須（退出はサーバー経由） | 不要（client 完結） |

→ 録画開始（増分3）と同じく、**サーバー処理の重心が LiveKit と逆**。LiveKit は「kick はサーバー権限」、Zoom は「host client が直接 kick」。POC の比較材料として parity-matrix に「サーバー重心の逆転」を録画・kick の2項目で明記する。

## 検証メモ
- `moderator-controls` は `canManageParticipants(role)`（moderator のみ true）でゲート。panelist/observer では非表示。
- kick の live 動作（対象が退出し参加者数が減る）は 2 参加者の実 join が前提（creds 必須）。creds 設定後に Playwright 2 タブ + `browser_handle_dialog` で検証する（README 参照）。
