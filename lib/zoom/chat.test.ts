import { describe, it, expect } from 'vitest';
import {
  canReceive,
  canSend,
  sendableChannels,
  resolveZoomDelivery,
  encodeEnvelope,
  decodeEnvelope,
  toChatView,
  CHAT_CHANNELS,
  type Participant,
} from './chat';

describe('権限マトリクス（minedia 実査仕様の写像）', () => {
  it('public: panelist/moderator は送信可、observer は閲覧のみ', () => {
    expect(canSend('panelist', 'public')).toBe(true);
    expect(canSend('moderator', 'public')).toBe(true);
    expect(canSend('observer', 'public')).toBe(false); // 閲覧のみ
    // 受信は全員
    expect(canReceive('panelist', 'public')).toBe(true);
    expect(canReceive('moderator', 'public')).toBe(true);
    expect(canReceive('observer', 'public')).toBe(true);
  });

  it('private(E+O): moderator/observer は送受信可、panelist は不可', () => {
    expect(canSend('moderator', 'private')).toBe(true);
    expect(canSend('observer', 'private')).toBe(true);
    expect(canSend('panelist', 'private')).toBe(false);
    expect(canReceive('panelist', 'private')).toBe(false);
  });

  it('observer_only: observer/moderator(Operator) は送受信可、panelist は不可', () => {
    expect(canSend('observer', 'observer_only')).toBe(true);
    expect(canSend('moderator', 'observer_only')).toBe(true); // Operator 集約
    expect(canSend('panelist', 'observer_only')).toBe(false);
    expect(canReceive('panelist', 'observer_only')).toBe(false);
  });

  it('送信可能チャネルがロールごとに正しい', () => {
    expect(sendableChannels('panelist')).toEqual(['public']);
    expect(sendableChannels('moderator')).toEqual(CHAT_CHANNELS); // 3 チャネル全て
    expect(sendableChannels('observer')).toEqual(['private', 'observer_only']);
  });
});

describe('resolveZoomDelivery（3 階層チャネルの Zoom 写像）', () => {
  const participants: Participant[] = [
    { userId: 1, role: 'moderator' },
    { userId: 2, role: 'panelist' },
    { userId: 3, role: 'observer' },
    { userId: 4, role: 'observer' },
  ];

  it('public は全員受信 → broadcast（sendToAll）', () => {
    expect(resolveZoomDelivery('public', participants, 1)).toEqual({ mode: 'broadcast' });
  });

  it('private は moderator+observer へ宛先限定の個別送信（自分は除外）', () => {
    const d = resolveZoomDelivery('private', participants, 1); // moderator が送信
    expect(d.mode).toBe('targeted');
    // 受信者 = observer 3,4（moderator は自分なので除外、panelist は受信権限なし）
    expect(d).toEqual({ mode: 'targeted', userIds: [3, 4] });
  });

  it('observer_only は observer 同士 + Operator(moderator) へ個別送信', () => {
    const d = resolveZoomDelivery('observer_only', participants, 3); // observer 3 が送信
    expect(d).toEqual({ mode: 'targeted', userIds: [1, 4] }); // moderator + 他 observer
  });

  it('対象受信者がいなければ targeted で空配列（誰にも届かない）', () => {
    const onlyPanelists: Participant[] = [
      { userId: 1, role: 'moderator' },
      { userId: 2, role: 'panelist' },
    ];
    expect(resolveZoomDelivery('observer_only', onlyPanelists, 1)).toEqual({ mode: 'targeted', userIds: [] });
  });
});

describe('封筒エンコード（channel + content_type を Zoom の単一 text に載せる）', () => {
  it('encode → decode で往復する', () => {
    const env = { channel: 'private', contentType: 'stamp', body: ':+1:' } as const;
    const enc = encodeEnvelope(env);
    expect(typeof enc).toBe('string');
    expect(decodeEnvelope(enc)).toEqual(env);
  });

  it('archive_status（録画状態通知）も載せられる', () => {
    const env = { channel: 'public', contentType: 'archive_status', body: 'recording' } as const;
    expect(decodeEnvelope(encodeEnvelope(env))).toEqual(env);
  });

  it('素のテキスト（封筒でない）は null', () => {
    expect(decodeEnvelope('hello world')).toBeNull();
    expect(decodeEnvelope('{"foo":1}')).toBeNull();
    expect(decodeEnvelope('not json {')).toBeNull();
  });
});

describe('toChatView（受信メッセージの正規化）', () => {
  it('sendToAll 受信（receiver.userId=0）は broadcast 扱い', () => {
    const v = toChatView({
      id: 'm1',
      message: 'hi all',
      sender: { name: 'Alice', userId: 1 },
      receiver: { name: 'Everyone', userId: 0 },
      timestamp: 1000,
    });
    expect(v.isBroadcast).toBe(true);
    expect(v.receiverUserId).toBeNull();
    expect(v.text).toBe('hi all');
    expect(v.hasFile).toBe(false);
  });

  it('個別送信は receiverUserId を保持する', () => {
    const v = toChatView({
      message: 'secret',
      sender: { name: 'Bob', userId: 2 },
      receiver: { name: 'Alice', userId: 1 },
      timestamp: 2000,
    });
    expect(v.isBroadcast).toBe(false);
    expect(v.receiverUserId).toBe(1);
  });

  it('封筒入りメッセージは body を text に展開し envelope を保持する', () => {
    const raw = encodeEnvelope({ channel: 'private', contentType: 'text', body: 'hello' });
    const v = toChatView({
      message: raw,
      sender: { name: 'Bob', userId: 2 },
      receiver: { name: 'Alice', userId: 1 },
      timestamp: 3000,
    });
    expect(v.text).toBe('hello');
    expect(v.envelope).toEqual({ channel: 'private', contentType: 'text', body: 'hello' });
  });

  it('ファイル添付メッセージを検出する', () => {
    const v = toChatView({
      file: { name: 'doc.pdf', size: 1234, type: 'application/pdf' },
      sender: { name: 'Alice', userId: 1 },
      receiver: { name: 'Bob', userId: 2 },
      timestamp: 4000,
    });
    expect(v.hasFile).toBe(true);
    expect(v.fileName).toBe('doc.pdf');
  });
});
