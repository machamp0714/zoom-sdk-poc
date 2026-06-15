# チャット機能 検証結果（Issue #3）

**対象**: `@zoom/videosdk@2.4.5` ／ Chromium（Playwright, fake media）／ 実 Zoom インフラ
**検証日**: 2026-06-15
**再現方法**: `pnpm dev` 起動後 `node scripts/verify-chat.mjs`（Alice=moderator / Bob=panelist / Carol=observer を同一セッションへ join し送受信を計測）
**生サンプル**: [`docs/samples/chat-samples.json`](./samples/chat-samples.json)
**実装**: 純ロジック [`lib/zoom/chat.ts`](../lib/zoom/chat.ts)（+ `chat.test.ts`）／ UI [`app/room/[sessionName]/ChatPanel.tsx`](../app/room/[sessionName]/ChatPanel.tsx)

> 本 Issue は本番実装ではなく **意思決定のための検証（PoC）**。
> 現行 minedia-www 実査チャットは **ActionCable + DB 永続化**で実装されており、
> 「Zoom ネイティブ（Chat client / Command channel）が実査チャット要件を満たせるか」を見極める。

---

## 結論サマリ（先に答え）

| Issue #3 の問い | 結論 |
|---|---|
| 最小構成のテキストチャット（全体）は動くか | ✅ **動く**（`sendToAll` → `chat-on-message`、実機 2 名で確認） |
| 宛先限定（private 基礎）の `send(text, userId)` は動くか | ✅ **動く**（受信側 `receiver.userId` が宛先になる） |
| Chat client と Command channel の使い分け | どちらも realtime テキスト配信。**Chat=履歴/権限/添付つき・UI 寄り**、**Command=軽量な制御信号向き**（下記 §3） |
| 3 階層チャネル（public/private/observer_only）を再現できるか | ⚠️ **再現可能だが「送信側クライアントの fan-out」依存**。Zoom にチャネル ACL は無い（§4） |
| ロール別送受信権限を Zoom だけで担保できるか | 🔴 **不可**。SDK が知るのは host/participant のみで panelist/observer を区別できない（§4, §5） |
| 永続化・履歴 | 🔴 **無し**。後から join した参加者は過去メッセージを一切見られない（§6 実測） |
| 添付 | ✅ **可**（`sendFile`、2GB/任意拡張子、本検証で送信成功。§7） |
| スタンプ / 録画状態通知（content_type） | ⚠️ Zoom に content_type 概念は無い。**アプリ層で封筒エンコードすれば表現可**（§8） |
| CSV エクスポート | 🔴 SDK 機能なし。**永続化が前提**（無いので別途実装が要る） |

### 推奨（→ `minedia/minedia-www#5317` への一次インプット）

**チャットは ActionCable + DB のまま継続し、Zoom Chat へは寄せない。** メディア基盤だけ Zoom へ差し替える。

理由（決定的なもの 3 点）:
1. **永続化・履歴・CSV が実査の必須要件**だが Zoom Chat には**サーバ側履歴が無い**（§6）。Zoom に寄せると結局 DB 永続化を自前で再実装することになり、ActionCable 版の利点を捨てて二重化するだけ。
2. **3 階層チャネル + ロール別権限はサーバ ACL が要る**が、Zoom は host/participant しか知らず、private/observer_only は「送信側が宛先を選ぶ fan-out」でしか作れない（§4-§5）。**秘匿性をクライアントに委ねる**ことになり、現行のサーバ集中管理（監査・改ざん耐性）から後退する。
3. 現行設計は元々「WebRTC 基盤を差し替えてもチャットは ActionCable 継続」を前提にしており、**Zoom 移行とチャット移行は分離できる**。チャットを動かしたまま安全にメディアだけ移せる。

> Zoom ネイティブが向くのは「録画状態通知」「タイピング中」「カーソル位置」等の**揮発で良い制御信号**（→ Command channel）。これらは将来 Command channel に寄せる余地がある（必須ではない）。

---

## 1. 全体チャット（`sendToAll`）— ✅ 動作

Alice(host) が `sendToAll` → Bob が `chat-on-message` で受信（実測, `chat-samples.json` A）。

```jsonc
// 受信した ChatMessage（Bob 視点）
{
  "id": "1-{4540E440-...}",
  "message": "{\"t\":\"mnd1\",\"c\":\"public\",\"k\":\"text\",\"b\":\"hello-all\"}", // ← 封筒(§8)
  "sender":   { "name": "Alice", "userId": 16778240, "userGuid": "..." },
  "receiver": { "name": "Everyone", "userId": 0 },   // ★ broadcast は receiver.userId = 0
  "timestamp": 1781488034247
}
```

→ **broadcast の判定は `receiver.userId === 0`（"Everyone"）**。`lib/zoom/chat.ts` の `toChatView` はこれを `isBroadcast` に正規化する。

## 2. 宛先限定（`send(text, userId)`）— ✅ 動作（private の基礎）

Alice が `send(text, bobUserId)` → Bob が受信。`receiver.userId` が宛先 Bob になる（A と区別できる）。

```jsonc
"receiver": { "name": "Bob", "userId": 33555456, "userGuid": "..." }
```

→ 「特定 1 名に送る」は確実に動く。**ただし「特定ロール集合に送る」は送信側が対象 userId を列挙する必要がある**（§4）。

## 3. Command channel — ✅ 動作 / Chat との違い

Alice `commandClient.send(text)`（userId 省略=broadcast）→ Bob が `command-channel-message` で受信。

```jsonc
// send() の戻り値（送信側）
{ "senderId": 16778240, "receiverId": 0, "text": "...", "timestamp": ... }   // senderId は number
// command-channel-message 受信ペイロード（Bob 視点）
{ "senderId": "16778240", "senderName": "Alice", "text": "...", "msgid": "..." } // ★ senderId は string
```

> ⚠️ **型の不一致（実測）**: `send()` 戻り値の `senderId` は **number**、受信イベントの `senderId` は **string**。d.ts も `CommandChannelMsg.senderId:number` vs 受信イベント `senderId:string` で食い違う。比較時は要正規化。

| 観点 | Chat client | Command channel |
|---|---|---|
| 用途 | 人間向けチャット | アプリ間の軽量シグナル |
| 履歴 `getHistory()` | あり（クライアント内のみ, §6） | **無し** |
| 権限 `setPrivilege` | あり（§5） | 無し（誰でも送れる） |
| 添付 `sendFile` | あり（§7） | 無し（テキストのみ） |
| 宛先 | `sendToAll` / `send(text,userId)` | `send(text)` / `send(text,userId)` |
| チャネル概念 | 無し | 無し |

→ **チャット本体は Chat client、録画状態通知やタイピング等の制御信号は Command channel** が素直。どちらも 3 階層チャネルや永続化は提供しない。

## 4. 3 階層チャネル（public / private / observer_only）— ⚠️ fan-out でのみ再現可

Zoom には **チャネル（room/topic）の概念が無い**。送れるのは「全員（`sendToAll`）」か「特定 userId（`send(text,userId)`）」だけ。よって:

| 論理チャネル | Zoom での実現 | 配信方法（`resolveZoomDelivery`） |
|---|---|---|
| public | 全員受信 | `sendToAll`（broadcast） |
| private（モデ+オブザーバ） | 受信権限者の userId へ**個別送信** | targeted: 各 userId に `send(text,userId)` |
| observer_only（オブザーバ同士） | 同上 | targeted |

実装は [`lib/zoom/chat.ts` `resolveZoomDelivery()`](../lib/zoom/chat.ts) に純関数化（テスト済み）。

**核心的な制約**:
- チャネル分離は**サーバ ACL ではなく「送信側クライアントが宛先を選ぶ fan-out」**でしか作れない。
  → 悪意あるクライアントは任意の相手へ送れる。**秘匿性・権限はクライアント任せ**で、サーバ強制ができない。
- targeted 送信には**受信者の app-role（panelist/observer）を知る必要がある**が、Zoom はそれを教えてくれない（§5）。

> 本 PoC の `ChatPanel.tsx` は、実機で動かすため **「封筒に channel を載せて `sendToAll` し、受信側が `canReceive(myRole, channel)` で表示フィルタ」** する方式を採る。これは **表示層の分離**であり、private を未認可クライアントに**届けない**transport 秘匿ではない点に注意（所見として明記）。

## 5. ロール別権限 — 🔴 Zoom は host/participant しか知らない

- JWT `role_type` は **host(1) / participant(0)** の 2 値のみ（既存 `lib/zoom/roles.ts` の通り）。
- `chat.getReceivers()` が返すのも **`isHost` / `isManager` だけ**（実測）:

```jsonc
"receivers": [
  { "userId": 0,        "displayName": "Everyone", "isHost": false, "isManager": false },
  { "userId": 33555456, "displayName": "Bob",      "isHost": false }   // panelist/observer の区別なし
]
```

→ **panelist と observer を SDK 側で判別できない**。3 階層の宛先解決に必要な app-role は、別途**自前で伝搬**（displayName への埋め込み / 別シグナル / サーバ状態）するしかない。

### 権限コントロール `setPrivilege`（実測）
- host が `setPrivilege(ChatPrivilege.NoOne=4)` → **participant の送信は止まる**（Bob の `sendToAll` がブロックされた）。
- ただしブロックは綺麗な `INSUFFICIENT_PRIVILEGES` ではなく **`{type:"OPERATION_TIMEOUT", errorCode:1}` で reject**された（送信が黙って落ちる挙動）。エラーハンドリングは reject 前提で書く必要がある。
- 表現できるのは `All=1 / NoOne=4 / EveryonePublicly=5` の 3 段階のみ。**「特定ロールだけ送信可」のような細粒度 ACL は不可**。

## 6. 永続化・履歴 — 🔴 サーバ側履歴なし（実測）

後から join した **Carol（observer）の `getHistory()` は length=0 / 受信イベントも 0 件**。一方、最初から居た Alice の `getHistory()` は 3 件（自分のクライアントに蓄積されただけ）。

```jsonc
"F_carolHistory":   { "historyLen": 0, "history": [], "rxLen": 0 },  // 後発参加者は過去を一切見れない
"F_aliceHistoryLen": 3                                                // 先発参加者のローカル蓄積のみ
```

→ **Zoom Chat に DB 的な永続化・サーバ履歴は無い**。`getHistory()` は「その接続が在席中に受け取った分」のローカルバッファ。
実査の **履歴取得 API / 再入室時の履歴復元 / CSV エクスポート / 録画後の証跡**は、Zoom だけでは満たせず**別途永続化が必須**。

## 7. 添付ファイル — ✅ 可（実測）

```jsonc
"E_fileTransfer": {
  "enabled": true,
  "setting": { "typeLimit": "", "sizeLimit": 2147483648 },  // 任意拡張子 / 2GB
  "sendFile": { "ok": true, "type": "function" }            // cancel 関数が返る = 送信開始成功
}
```

→ `chat.sendFile(file, userId)` は動作。ファイルは Zoom のファイルサーバに暗号化アップロードされ、受信側は `downloadFile()` で復号 DL。
ただし**宛先 userId 必須**（全員添付は個別 fan-out）。「モデレーターのみ添付可」の権限は §5 同様アプリ層で担保。

## 8. content_type（text / stamp / archive_status）— ⚠️ アプリ層エンコードで表現

Zoom の text は**単一文字列**で content_type も channel も持たない。実査の `content_type` と 3 階層 channel を載せるには**封筒（JSON）に詰める**必要がある:

```jsonc
// lib/zoom/chat.ts encodeEnvelope / decodeEnvelope
{ "t": "mnd1", "c": "private", "k": "stamp", "b": ":+1:" }
//  ↑tag       ↑channel        ↑content_type ↑body
```

→ stamp / archive_status（録画状態通知）も**封筒で表現可能**（テスト済み）。ただしこれは「Zoom が機能を持つ」のではなく「**アプリ側で全部組む**」ことを意味する。録画状態通知は Command channel に寄せるのが軽量。

---

## 付録: 実査チャット要件 × Zoom 対応一覧

| 要件 | Zoom での扱い | 判定 | 追加実装 |
|---|---|:---:|---|
| 全体テキスト送受信 | `sendToAll` / `chat-on-message` | ✅ 可 | 不要 |
| 1:1 テキスト | `send(text, userId)` | ✅ 可 | 不要 |
| 3 階層チャネル | チャネル概念なし → fan-out で擬似再現 | ⚠️ 制約あり | 宛先解決ロジック + app-role 伝搬 |
| ロール別送受信権限 | host/participant のみ・`setPrivilege` 3 段階 | 🔴 不足 | アプリ層 ACL（サーバ強制は別途） |
| 永続化（DB 保存） | 無し | 🔴 不可 | DB 永続化を自前実装 |
| 履歴取得 / 再入室復元 | `getHistory()` はローカル在席分のみ | 🔴 不可 | 永続化前提で API 実装 |
| CSV エクスポート | 無し | 🔴 不可 | 永続化前提で実装 |
| 添付（モデのみ） | `sendFile`（2GB/任意型） | ✅ 可 | 「モデのみ」はアプリ層で制御 |
| スタンプ | content_type なし → 封筒で表現 | ⚠️ 要実装 | 封筒エンコード + UI |
| 録画状態通知（archive_status） | 封筒 or Command channel | ⚠️ 要実装 | Command channel 推奨 |

→ ✅ が「テキスト送受信そのもの」、🔴 が「実査の中核（永続化・履歴・CSV・厳密な権限）」に集中する。
**実査の本質要件ほど Zoom ネイティブでは満たせず自前実装に戻る**ため、ActionCable + DB 継続が妥当（結論サマリ参照）。
