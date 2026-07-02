# ミラールーム検証（Issue #4: observer 不可視化）一次知見

対象: @zoom/videosdk 2.4.5 / 検証日: 2026-07-02 / ハーネス: `pnpm verify:mirror-room`
スペック: `docs/superpowers/specs/2026-07-02-mirror-room-design.md`
一次データ: `docs/samples/mirror-room-samples.json`（session `mirror-1782969859`、実 Zoom・3参加者）

## 結論

**アプリ UI 層のミラールームは成立する。** observer は受信専用で join し（映像・音声とも publish なし）、
panelist の UI（参加者一覧・映像グリッド・参加者数）には一切現れず、moderator には 👁 バッジ付きで表示された。
役割判別チャネル（JWT `user_identity` への役割埋め込み）も実機で成立。

| 項目 | 結果 | 実測 |
|---|:---:|------|
| V1 受信専用音声（speakerOnly） | ✅ | `startAudio({speakerOnly:true})` 成功、マイク権限プロンプトなし、`bVideoOn:false` |
| V2 panelist UI から不可視 | ✅ | 一覧=「参加者（2）pan（自分）/ mod」、グリッド2セル |
| V3 observer のメディア受信 | ✅ | 映像2本受信、audio decode イベント 8 回（bitrate 47kbps, loss 0%） |
| V4 moderator から可視 | ✅ | 一覧=「参加者（3）… obs 👁観察者」、バッジ1 |
| V5 役割判別チャネル | ✅ | remote の `userIdentity` に `observer/obs-tvb5iu` が乗る |
| V6 SDK レベル漏洩 | ⚠️想定通り | panelist にも observer の `user-added` が届く（アプリ UI 層秘匿の既知の限界） |

## V1: 受信専用音声（speakerOnly）

- `stream.startAudio({ speakerOnly: true })` は fake-media 環境でマイク権限なしに成功。
- observer 自身: `{ isSpeakerOnly: true, muted: null, bVideoOn: false, audio: "computer" }`。
- **peers から見た observer も `isSpeakerOnly: true` / `muted: null`**（v5.observerEntry）。つまり
  「音声デバイスを繋がず聴いているだけの参加者」であることは SDK データ上は他者から観測可能。
  UI フィルタで隠れるため実用上は問題ないが、devtools では判別できる。

## V2: panelist UI からの不可視

- participant-list 実測: `参加者（2）\npan（自分）\nmod` — observer 名は現れず、**人数表示も 2**。
- video-grid は 2 セル（mod + 自分）。observer は publish しないため、可視性ガード以前にセル自体が生成されない。

## V3: observer のメディア受信

- 映像: moderator / panelist の 2 本を受信・描画。
- 音声: `audio-statistic-data-change`（decode 側, `encoding:false`）が 8 秒間で 8 イベント。
  最終値 `bitrate 47.3kbps / rtt 0 / loss 0 / jitter 7 / sample_rate 48`。受信専用音声で実データが流れている。
- 観察: observer 側グリッドが 4 セルと計上された（映像は 2 本）。dev の React StrictMode 二重マウントで
  `VideoGrid` の imperative な cell div が重複した疑い（cleanup は `detachVideo` するが div を remove しない）。
  ミラールーム機能の欠陥ではないが、`VideoGrid` の既知の quirk としてここに記録する。

## V4: moderator からの可視性

- participant-list 実測: `参加者（3）\nmod（自分）\npan\nobs 👁観察者`。バッジ testid も 1 件検出。
- ModeratorControls（kick 一覧）にも observer は表示される（moderator は観察者の入退室を把握できる）。

## V5: 役割判別チャネル（userIdentity / userKey）

- `getAllUser()` のスナップショットでは **`userIdentity` と `userKey` の両方**に JWT の `user_identity`
  （`role/base` 形式、例 `observer/obs-tvb5iu`）が乗った。
- ただし **`user-added` イベントのペイロード時点では `userKey: null`、`userIdentity` のみ**（v6 実測）。
  → 判別は `userIdentity` を優先する `participantRole()` の実装で正しい。SDK 型上 `userIdentity` は
  deprecated（後継 `userKey`）だが、2.4.5 実機ではイベント時点の即時判別に使えるのは `userIdentity` 側。
- 35 文字制限: 本検証の identity は最長 22 文字で制限に接触せず。長い表示名を使う場合は
  `encodeIdentity` の切り詰めが働く（role プレフィックスは常に生存）。

## V6: SDK レベルの漏洩点（アプリ UI 層秘匿の限界）

panelist クライアントにも以下は届く。自社アプリ UI しか見ない前提でのみ秘匿が成立する:

- observer join 時の `user-added` イベント（ペイロードに `displayName: "obs"`, `userIdentity: "observer/obs-tvb5iu"`）。
- `getAllUser()` に observer がフル情報で列挙される（identity・isSpeakerOnly 含む）。
- devtools / ネットワーク層での観測。
- **role はトークン発行時にクライアント自己申告**（本 PoC の `/api/token` は無認証で `role` を受ける）。
  つまり誰でも observer（panelist から隠れる）や moderator（host トークン + observer 一覧閲覧）を
  自己選択できる。**本番では認証済みユーザーの role をサーバー側で決定してから発行することが
  本秘匿機構の成立条件**。発行後の偽装は不可（role はサーバーが JWT `user_identity` に署名して埋め込み、
  `parseIdentityRole` は先頭プレフィックスのみ読むため body 経由の `observer/x` 注入も効かない）。
- 対象者がブラウザ拡張等で DOM 外のデータを見る運用リスクは残る。SDK レベルの秘匿が要件になった場合は
  livekit の `ParticipantPermission.hidden`（サーバーレベル不可視）が対照（→ `cannot-reproduce.md`）。

## V7: チャットによる露呈（記録のみ）

observer が Zoom ネイティブチャット（`sendToAll` 等）で発言すると全参加者に sender が見え存在が露呈する。
Issue #3 で「チャットは ActionCable/自社基盤を継続」が推奨済みのため、本番構成では該当しない。
自社チャット側で observer 発言をパネリストへ配信しない ACL は自社実装の責務。

## livekit との対比

- livekit: `ParticipantPermission.hidden` で**サーバーレベル**の不可視参加者をネイティブ提供
  （他参加者のイベント・参加者リストに現れない）。
- Zoom Video SDK: 相当機能なし。本検証の**アプリ UI 層フィルタ + 役割埋め込み identity** が現実解。
- 実装コスト: identity エンコード（サーバー）+ 可視性マトリクス + UI フィルタ 3 箇所で小規模。
  parity-matrix #10 参照。
