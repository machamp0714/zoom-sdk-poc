'use client';
import { useEffect, useRef, useState } from 'react';
import {
  canReceive,
  sendableChannels,
  encodeEnvelope,
  decodeEnvelope,
  toChatView,
  type ChatChannel,
  type ChatContentType,
} from '@/lib/zoom/chat';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; role: Role };

type Transport = 'chat' | 'command';

type Line = {
  key: string;
  senderName: string;
  channel: ChatChannel;
  contentType: ChatContentType;
  body: string;
  transport: Transport;
  isBroadcast: boolean;
  ts: number;
};

const CHANNEL_LABEL: Record<ChatChannel, string> = {
  public: 'public（全員）',
  private: 'private（モデ+オブザーバ）',
  observer_only: 'observer_only（オブザーバ同士）',
};

// Issue #3 検証用チャット。Zoom Chat client と Command channel の両方で
// 「3 階層チャネル + content_type」をアプリ層エンコードして送受信し、使い分けを比較する。
// 重要な制約（→ docs/chat-verification.md）:
//  - Zoom には channel も content_type も無いため封筒(JSON)に詰めて単一 text で運ぶ。
//  - private/observer_only も transport 上は全員へ届く（sendToAll/broadcast）。
//    各クライアントが canReceive で表示フィルタする = **表示層の分離**であり、
//    transport レベルの秘匿（=受信させない）は targeted send(text,userId) が要る。
export function ChatPanel({ client, role }: Props) {
  const [transport, setTransport] = useState<Transport>('chat');
  const [channel, setChannel] = useState<ChatChannel>(sendableChannels(role)[0] ?? 'public');
  const [contentType, setContentType] = useState<ChatContentType>('text');
  const [text, setText] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const myChannels = sendableChannels(role);

  // 受信配線。chat-on-message / command-channel-message の両方を購読し、
  // 封筒を復号 → canReceive で自ロールの可視チャネルだけ表示する。
  useEffect(() => {
    const onChat = (payload: any) => {
      const v = toChatView(payload);
      const env = v.envelope ?? { channel: 'public' as ChatChannel, contentType: 'text' as ChatContentType, body: v.text ?? (v.hasFile ? `[file] ${v.fileName}` : '') };
      if (!canReceive(role, env.channel)) return; // 自ロールに見えないチャネルは破棄
      setLines((prev) => [...prev, {
        key: `c-${v.id ?? v.timestamp}-${v.senderUserId}`,
        senderName: v.senderName, channel: env.channel, contentType: env.contentType,
        body: env.body, transport: 'chat', isBroadcast: v.isBroadcast, ts: v.timestamp,
      }]);
    };
    const onCmd = (payload: any) => {
      const env = decodeEnvelope(payload?.text ?? '') ?? { channel: 'public' as ChatChannel, contentType: 'text' as ChatContentType, body: payload?.text ?? '' };
      if (!canReceive(role, env.channel)) return;
      setLines((prev) => [...prev, {
        key: `m-${payload?.msgid ?? payload?.timestamp}-${payload?.senderId}`,
        senderName: payload?.senderName ?? String(payload?.senderId ?? '?'),
        channel: env.channel, contentType: env.contentType, body: env.body,
        transport: 'command', isBroadcast: payload?.receiverId == null, ts: payload?.timestamp ?? 0,
      }]);
    };
    client.on('chat-on-message', onChat);
    client.on('command-channel-message', onCmd);
    return () => {
      client.off?.('chat-on-message', onChat);
      client.off?.('command-channel-message', onCmd);
    };
  }, [client, role]);

  async function send() {
    setError(null);
    const body = text.trim();
    if (!body) return;
    const encoded = encodeEnvelope({ channel, contentType, body });
    try {
      if (transport === 'chat') {
        const chat = client.getChatClient();
        // public は sendToAll。private/observer_only も PoC では sendToAll + 受信側フィルタ
        // （targeted send は remote の app-role が SDK から取れず再現不可。所見参照）。
        const r = await chat.sendToAll(encoded);
        if (r instanceof Error) throw r;
      } else {
        const cmd = client.getCommandClient();
        const r = await cmd.send(encoded); // userId 省略 = broadcast
        if (r instanceof Error || (r && (r as any).type === 'error')) throw new Error(JSON.stringify(r));
      }
      setText('');
    } catch (e) {
      setError(String(e));
    }
  }

  async function sendFile() {
    setError(null);
    const f = fileRef.current?.files?.[0];
    if (!f) return;
    try {
      const chat = client.getChatClient();
      if (!chat.isFileTransferEnabled?.()) {
        setError('file transfer 無効（アカウント設定 / プランで未許可）');
        return;
      }
      // 添付は個別 userId 必須。検証用に「最初の他参加者」へ送る。
      const me = client.getCurrentUserInfo?.();
      const other = (client.getAllUser?.() ?? []).find((u: any) => u.userId !== me?.userId);
      if (!other) { setError('添付先の参加者がいません'); return; }
      const r = await chat.sendFile(f, other.userId);
      if (r instanceof Error) throw r;
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section data-testid="chat-panel" style={{ padding: 8, border: '1px solid #ccc', borderRadius: 4, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>チャット（Issue #3 検証）</strong>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <label>transport:{' '}
          <select data-testid="chat-transport" value={transport} onChange={(e) => setTransport(e.target.value as Transport)}>
            <option value="chat">Chat client</option>
            <option value="command">Command channel</option>
          </select>
        </label>
        <label>channel:{' '}
          <select data-testid="chat-channel" value={channel} onChange={(e) => setChannel(e.target.value as ChatChannel)}>
            {myChannels.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
          </select>
        </label>
        <label>type:{' '}
          <select data-testid="chat-type" value={contentType} onChange={(e) => setContentType(e.target.value as ChatContentType)}>
            <option value="text">text</option>
            <option value="stamp">stamp</option>
            <option value="archive_status">archive_status</option>
          </select>
        </label>
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <input
          data-testid="chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
          placeholder="メッセージ"
          style={{ flex: 1 }}
        />
        <button data-testid="chat-send" onClick={send}>送信</button>
      </div>

      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input ref={fileRef} type="file" data-testid="chat-file" style={{ fontSize: 11 }} />
        <button data-testid="chat-send-file" onClick={sendFile}>添付送信</button>
      </div>

      {error && <span data-testid="chat-error" style={{ color: 'red' }}>{error}</span>}

      <ul data-testid="chat-log" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 200, overflowY: 'auto' }}>
        {lines.map((l) => (
          <li key={l.key} data-testid="chat-line" style={{ borderTop: '1px solid #eee', padding: '2px 0' }}>
            <code style={{ color: '#888' }}>[{l.transport}/{l.channel}/{l.contentType}]</code>{' '}
            <strong>{l.senderName}</strong>: {l.body}
          </li>
        ))}
      </ul>
    </section>
  );
}
