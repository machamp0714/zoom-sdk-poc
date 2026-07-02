# ミラールーム検証（observer 不可視化）設計 — Issue #4

日付: 2026-07-02 / 対象: GH-5317 メディアベンダ選定 PoC

## 目的

observer が moderator / panelist の映像・音声を **subscribe のみ**行い、自身は一切 publish せず、
**panelist に観察者の存在を認識させない**「ミラールーム」を Zoom Video SDK で実現できるか検証する。

## 秘匿レベル（確定済みの前提）

- **アプリ UI 層での秘匿で十分**（ユーザー確認済み）。observer も同一セッションに join するが、
  panelist 側アプリの参加者一覧・映像グリッド・参加者数から observer を除外して表示しない。
- SDK イベント（`user-added` / `getAllUser()`）上は observer が存在する。devtools を開けば分かるが、
  インタビュー対象者は自社アプリ UI しか見ない前提で実用上は秘匿できる。
- **moderator の UI には observer を表示する**（AFK のため推奨案で確定。運営上、モデレーターは
  観察者の入退室を把握できるべき。実査の一般的運用に合致）。
- SDK レベルの漏洩点は列挙して記録する（検証項目 V6）。

## 役割判別チャネルの選定

panelist 側で「誰が observer か」を判別できないと UI から除外できない。現状 `user_identity` は
`名前-乱数` で役割情報を含まない。

| 案 | 内容 | 評価 |
|---|------|------|
| **A. JWT `user_identity` に役割を埋め込む（採用）** | サーバーが `role/name-乱数` 形式で署名。他参加者は `getAllUser()[].userIdentity`（SDK 型では deprecated、後継 `userKey`）から読む | 追加シグナリング不要・遅延参加でも成立・サーバー署名で改竄困難。**実機で remote participant から読めるかが検証点 V5** |
| B. displayName プレフィックス規約 | `[obs]名前` で join | 確実に全員へ届くが表示名を汚染し、全 UI で strip が必要。A が不成立の場合のフォールバック |
| C. moderator が command channel でロスター配布 | Issue #3 検証済みの command channel を利用 | moderator 在室前提・遅延参加レース・observer が受動でいられない。不採用（Issue #3 知見: `getReceivers` は isHost/isManager しか公開せず役割情報なし） |

## アーキテクチャ / コンポーネント

1. **`lib/zoom/identity.ts`（新規）+ `roles.ts` 拡張**
   - `encodeIdentity(role, base)` / `parseIdentity(userIdentity): { role, base }`。役割を判別できない
     参加者は**「隠さない」側に倒す**（誤って本物の参加者を隠すより、observer が見える事故の方が検知しやすい）。
   - 可視性マトリクス `isVisibleTo(viewerRole, participantRole)`:
     observer は moderator と observer から見え、**panelist からは不可視**。それ以外は全員可視。
2. **`/api/token`**: role エンコードをサーバー側に移動（client は name+role を送り、サーバーが
   `role/name-乱数` を組み立てて署名）。
3. **observer の join フロー（RoomBody / 新 `ObserverAudio`）**
   - join 後に `stream.startAudio({ speakerOnly: true })` を呼ぶ（受信専用・マイク非接続）。
   - autoplay 制約対策: クリックジェスチャー起点のボタン「音声を受信」を置く（Safari は
     `autoStartAudioInSafari` の挙動も記録）。
   - observer のコードパスに `startVideo` / mic 接続を一切置かない（既存の `canBroadcast` ガード踏襲）。
4. **panelist 側フィルタリング**
   - 新 `ParticipantList` コンポーネント（全ロール共通）: 可視性マトリクスで filter。moderator には
     observer を 👁 バッジ付きで表示。
   - `RoomClient` の参加者数表示もフィルタ後の人数にする。
   - `VideoGrid.render()` にも可視性ガード（observer は publish しない建前だが、バグで publish
     された場合でも panelist グリッドに出さない防御）。
5. **検証ハーネス**: `scripts/verify-mirror-room.mjs`（verify-chat.mjs 踏襲、実 Zoom に 3 参加者で接続）
   + サンプル採取 `docs/samples/mirror-room-samples.json`。
6. **ドキュメント**: `docs/mirror-room.md`（一次知見）、`parity-matrix.md` に行追加。
   **livekit 対比の要点**: livekit は `ParticipantPermission.hidden` で**サーバーレベルの不可視参加者**を
   ネイティブ提供。Zoom Video SDK に相当機能はなくアプリ層秘匿のみ → ⚠️（この差分の確定自体が成果物）。

## 検証項目（成功基準）

| # | 検証内容 |
|---|---------|
| V1 | observer が `startAudio({ speakerOnly: true })` でマイク権限プロンプトなしに音声受信できる。peers から見た `isSpeakerOnly` / `muted` の見え方を記録 |
| V2 | observer 在室中、panelist の UI（映像グリッド・参加者数・参加者一覧）に observer が一切現れない |
| V3 | observer が moderator / panelist の映像・音声を受信できる |
| V4 | moderator の UI には observer がバッジ付きで表示される |
| V5 | remote participant の `userIdentity` / `userKey` が実機で読める（役割判別チャネル成立）。不成立なら案 B へフォールバック |
| V6 | SDK レベルの漏洩点の列挙（`user-added`、`getAllUser()`、session 情報、devtools）→ `docs/mirror-room.md` に記録 |
| V7 | （記録のみ）observer がチャット送信すると存在が露呈する。Issue #3 の「チャットは ActionCable/自社基盤へ」推奨により回避される旨を明記 |

## エラーハンドリング

- autoplay 制約で `startAudio` が失敗 → ボタン再試行 UI。
- `userIdentity` が remote で空 → 判別不能参加者は「隠さない」側に倒し、フォールバック B を検討。
- observer のトークンは従来通り `role_type: 0`（トークン層で publish 禁止を表現できない既知の制約は
  parity-matrix #2 の通り）。

## テスト

- unit（vitest）: identity encode/parse、可視性マトリクス、token への role 埋め込み。
- live ハーネス: `pnpm verify:mirror-room`（3 参加者、実 Zoom）。
- 手動: 3 ブラウザ（moderator / panelist / observer）で V1〜V4 を目視確認。

## スコープ外

- SDK レベルの完全秘匿（別セッション + メディア中継 / RTMP / bot 中継）。今回はアプリ UI 層で十分と確定済み。
- Zoom ネイティブチャットへの observer 対応（Issue #3 で ActionCable 継続が推奨済み）。
