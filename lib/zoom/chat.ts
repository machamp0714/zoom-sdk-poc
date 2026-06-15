// 実査チャットの中核ロジック（純関数）。
//
// minedia-www（OpenTok 版）の実査チャットは ActionCable + DB で
//   - 3 階層チャネル: public / private / observer_only
//   - content_type: text / stamp / archive_status
//   - ロール別の送受信権限
// を表現している（Issue #3 §2-1）。Zoom Video SDK の Chat / Command channel は
// **realtime のみ・チャネルも content_type も無い単一テキスト**しか持たないため、
// これらを Zoom 上で再現するには「アプリ層でのチャネル/型のエンコード」と
// 「宛先限定の個別送信によるチャネル分離」が必要になる。
// 本ファイルはその写像ロジックを純関数として実装し、vitest で振る舞いを固定する。
// 所見は docs/chat-verification.md（一次資料）。

import type { Role } from './roles';

// ─────────────────────────────────────────────────────────────────────────
// チャネル / content_type 定義（minedia 実査仕様の写像）
// ─────────────────────────────────────────────────────────────────────────

/** minedia 実査チャットの 3 階層チャネル。 */
export type ChatChannel = 'public' | 'private' | 'observer_only';
export const CHAT_CHANNELS: ChatChannel[] = ['public', 'private', 'observer_only'];

/** minedia の content_type。Zoom には無いためアプリ層で表現する。 */
export type ChatContentType = 'text' | 'stamp' | 'archive_status';

// minedia は 4 ロール（User=パネリスト / Employee=モデレーター / Observer / Operator=運営）。
// 本 PoC は 3 ロール（panelist / moderator / observer）。
// 写像: panelist=User、observer=Observer、moderator=Employee + Operator（host に集約）。
// → moderator は Operator として「3 チャネル全て参加可」を担う。

// ─────────────────────────────────────────────────────────────────────────
// 送受信権限マトリクス（Issue #3 §2-1 のロール別マトリクスを写像）
// ─────────────────────────────────────────────────────────────────────────

// 受信（閲覧）可否。
const RECEIVE: Record<ChatChannel, Record<Role, boolean>> = {
  public: { panelist: true, moderator: true, observer: true },
  private: { panelist: false, moderator: true, observer: true },
  observer_only: { panelist: false, moderator: true, observer: true },
};

// 送信可否。observer は public では「閲覧のみ」（受信可・送信不可）。
const SEND: Record<ChatChannel, Record<Role, boolean>> = {
  public: { panelist: true, moderator: true, observer: false },
  private: { panelist: false, moderator: true, observer: true },
  observer_only: { panelist: false, moderator: true, observer: true },
};

/** role が channel を閲覧（受信）できるか。 */
export function canReceive(role: Role, channel: ChatChannel): boolean {
  return RECEIVE[channel][role];
}

/** role が channel に送信できるか。 */
export function canSend(role: Role, channel: ChatChannel): boolean {
  return SEND[channel][role];
}

/** role が送信可能なチャネル一覧（UI のチャネル選択肢に使う）。 */
export function sendableChannels(role: Role): ChatChannel[] {
  return CHAT_CHANNELS.filter((c) => canSend(role, c));
}

// ─────────────────────────────────────────────────────────────────────────
// Zoom 配信プランの解決（3 階層チャネルの再現可否を表すロジック）
// ─────────────────────────────────────────────────────────────────────────

export interface Participant {
  userId: number;
  role: Role;
}

/**
 * Zoom 上でチャネルを再現するための配信方法。
 * - broadcast: 全員受信で良い → `chatClient.sendToAll(text)` が使える。
 * - targeted:  受信者を限定する必要がある → 各 userId に `chatClient.send(text, userId)`
 *              （または `commandClient.send(text, userId)`）を **個別に** 投げる。
 */
export type ZoomDelivery =
  | { mode: 'broadcast' }
  | { mode: 'targeted'; userIds: number[] };

/**
 * 論理チャネルを Zoom の realtime プリミティブへ落とす。
 *
 * public は全員受信なので sendToAll で済む。private / observer_only は
 * Zoom にチャネル ACL が無いため、「受信権限を持つ参加者の userId へ個別送信」する
 * しかない。= **チャネル分離はサーバーではなく送信側クライアントの fan-out で担保**される。
 * これが「3 階層を厳密に再現できるか」の答え（再現は可能だが ACL はクライアント任せ）。
 */
export function resolveZoomDelivery(
  channel: ChatChannel,
  participants: Participant[],
  selfUserId: number,
): ZoomDelivery {
  if (channel === 'public') return { mode: 'broadcast' };
  const userIds = participants
    .filter((p) => p.userId !== selfUserId && canReceive(p.role, channel))
    .map((p) => p.userId);
  return { mode: 'targeted', userIds };
}

// ─────────────────────────────────────────────────────────────────────────
// チャネル + content_type のエンコード（Zoom の単一 text フィールドに載せる）
// ─────────────────────────────────────────────────────────────────────────

export interface ChatEnvelope {
  channel: ChatChannel;
  contentType: ChatContentType;
  body: string;
}

const ENVELOPE_TAG = 'mnd1'; // minedia envelope v1 識別子

/**
 * Zoom の text は「チャネル」も「content_type」も持たない単一文字列。
 * 実査の channel / content_type を載せるにはアプリ層で JSON 封筒に詰める必要がある。
 * （= Zoom ネイティブだけでは表現できないことの具体例）
 */
export function encodeEnvelope(e: ChatEnvelope): string {
  return JSON.stringify({ t: ENVELOPE_TAG, c: e.channel, k: e.contentType, b: e.body });
}

/** 封筒文字列を復号。封筒でない（素のテキスト）なら null。 */
export function decodeEnvelope(text: string): ChatEnvelope | null {
  try {
    const o = JSON.parse(text);
    if (!o || o.t !== ENVELOPE_TAG) return null;
    if (!CHAT_CHANNELS.includes(o.c)) return null;
    return { channel: o.c, contentType: o.k ?? 'text', body: String(o.b ?? '') };
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 受信メッセージの正規化（Zoom ChatMessage → 表示用ビュー）
// ─────────────────────────────────────────────────────────────────────────

// Zoom の chat.d.ts ChatMessage の必要部分のみ。
export interface ZoomChatMessage {
  id?: string;
  message?: string;
  file?: { name: string; size: number; type: string; fileUrl?: string };
  sender: { name: string; userId: number };
  receiver?: { name: string; userId: number };
  timestamp: number;
}

export interface ChatMessageView {
  id: string | null;
  senderName: string;
  senderUserId: number;
  /** 宛先 userId。broadcast（sendToAll）の場合は null。 */
  receiverUserId: number | null;
  isBroadcast: boolean;
  text: string | null;
  hasFile: boolean;
  fileName: string | null;
  /** 封筒が載っていれば復号したチャネル/型。素のテキストなら null。 */
  envelope: ChatEnvelope | null;
  timestamp: number;
}

// sendToAll の受信側 receiver.userId は 0（= Everyone）になる。個別送信なら自分の userId。
export function toChatView(m: ZoomChatMessage): ChatMessageView {
  const receiverUserId = m.receiver?.userId ?? null;
  const isBroadcast = !receiverUserId; // 0 / undefined / null = 全体宛
  const envelope = m.message ? decodeEnvelope(m.message) : null;
  return {
    id: m.id ?? null,
    senderName: m.sender.name,
    senderUserId: m.sender.userId,
    receiverUserId: isBroadcast ? null : receiverUserId,
    isBroadcast,
    text: envelope ? envelope.body : (m.message ?? null),
    hasFile: m.file != null,
    fileName: m.file?.name ?? null,
    envelope,
    timestamp: m.timestamp,
  };
}
