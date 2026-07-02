# ミラールーム検証（Issue #4: observer 不可視化）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** observer が moderator/panelist の映像・音声を subscribe のみ行い、自身は publish せず、panelist のアプリ UI から存在が見えない「ミラールーム」を実装し、実 Zoom に対して検証項目 V1〜V7 を計測・記録する。

**Architecture:** JWT `user_identity` に `role/base` 形式で役割を埋め込み（サーバー署名）、各クライアントは remote participant の `userIdentity`/`userKey` から役割を復元して可視性マトリクスで UI をフィルタする。observer は `startAudio({ speakerOnly: true })` で受信専用音声。検証は Playwright ハーネス（`verify-connection-test.mjs` 踏襲）で 3 参加者を実 Zoom に接続して行う。

**Tech Stack:** Next.js 16 (App Router) / @zoom/videosdk 2.4.5 / vitest / Playwright（fake media）

## Global Constraints

- スペック: `docs/superpowers/specs/2026-07-02-mirror-room-design.md`
- 秘匿はアプリ UI 層のみ（SDK レベルの秘匿はスコープ外）。moderator の UI には observer を 👁 バッジ付きで表示する。
- 役割を判別できない参加者は**「隠さない」側に倒す**。
- Zoom Video SDK の `user_identity` は**最大 35 文字**（超過時の挙動も検証対象）。
- observer のトークンは従来通り `role_type: 0`。`roles.ts` の既存 API（`canBroadcast` 等）は変更しない。
- コミットメッセージは既存規約 `[#5317] ...` に従う。
- AGENTS.md の指示: Next.js のコードを書く前に `node_modules/next/dist/docs/` の該当ガイドを確認すること（本計画は既存コンポーネントのパターン踏襲が主で、新しい Next.js API は使わない）。

---

### Task 1: `lib/zoom/identity.ts` — 役割エンコード + 可視性マトリクス

**Files:**
- Create: `lib/zoom/identity.ts`
- Test: `lib/zoom/identity.test.ts`

**Interfaces:**
- Consumes: `Role`, `ROLES`（`lib/zoom/roles.ts`）
- Produces:
  - `encodeIdentity(role: Role, base: string): string` — `"observer/alice-x1y2z3"` 形式、35 文字に切り詰め
  - `parseIdentityRole(userIdentity: string | null | undefined): Role | null` — 判別不能は `null`
  - `participantRole(u: { userIdentity?: string; userKey?: string }): Role | null` — SDK participant から役割復元（`userIdentity` 優先、なければ `userKey`）
  - `isVisibleTo(viewer: Role, participant: Role | null): boolean` — observer は panelist から不可視、`null` は全員可視

- [ ] **Step 1: 失敗するテストを書く**

`lib/zoom/identity.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { encodeIdentity, parseIdentityRole, participantRole, isVisibleTo } from './identity';

describe('encodeIdentity / parseIdentityRole', () => {
  it('encodes role as "role/base" and parses it back', () => {
    const id = encodeIdentity('observer', 'alice-x1y2z3');
    expect(id).toBe('observer/alice-x1y2z3');
    expect(parseIdentityRole(id)).toBe('observer');
    expect(parseIdentityRole(encodeIdentity('moderator', 'bob'))).toBe('moderator');
    expect(parseIdentityRole(encodeIdentity('panelist', 'carol'))).toBe('panelist');
  });
  it('caps identity at 35 chars (Zoom user_identity limit)', () => {
    const id = encodeIdentity('observer', 'a'.repeat(50));
    expect(id.length).toBe(35);
    expect(parseIdentityRole(id)).toBe('observer'); // role プレフィックスは生き残る
  });
  it('returns null for unknown/missing identities', () => {
    expect(parseIdentityRole(undefined)).toBeNull();
    expect(parseIdentityRole(null)).toBeNull();
    expect(parseIdentityRole('')).toBeNull();
    expect(parseIdentityRole('alice-x1y2z3')).toBeNull(); // 旧形式（role なし）
    expect(parseIdentityRole('admin/alice')).toBeNull(); // 未知ロール
  });
});

describe('participantRole', () => {
  it('reads userIdentity first, falls back to userKey', () => {
    expect(participantRole({ userIdentity: 'observer/a' })).toBe('observer');
    expect(participantRole({ userKey: 'panelist/b' })).toBe('panelist');
    expect(participantRole({ userIdentity: 'observer/a', userKey: 'panelist/b' })).toBe('observer');
    expect(participantRole({})).toBeNull();
  });
});

describe('isVisibleTo', () => {
  it('hides observer from panelist only', () => {
    expect(isVisibleTo('panelist', 'observer')).toBe(false);
    expect(isVisibleTo('moderator', 'observer')).toBe(true);
    expect(isVisibleTo('observer', 'observer')).toBe(true);
  });
  it('shows broadcasters to everyone', () => {
    for (const viewer of ['moderator', 'panelist', 'observer'] as const) {
      expect(isVisibleTo(viewer, 'moderator')).toBe(true);
      expect(isVisibleTo(viewer, 'panelist')).toBe(true);
    }
  });
  it('never hides unidentifiable participants (fail-open)', () => {
    expect(isVisibleTo('panelist', null)).toBe(true);
  });
});
```

- [ ] **Step 2: テストが失敗することを確認**

Run: `pnpm vitest run lib/zoom/identity.test.ts`
Expected: FAIL（`Cannot find module './identity'`）

- [ ] **Step 3: 最小実装**

`lib/zoom/identity.ts`:

```ts
import { ROLES, type Role } from './roles';

// user_identity 形式: "<role>/<base>"。Zoom Video SDK JWT の user_identity は最大 35 文字。
const MAX_IDENTITY_LEN = 35;

export function encodeIdentity(role: Role, base: string): string {
  return `${role}/${base}`.slice(0, MAX_IDENTITY_LEN);
}

export function parseIdentityRole(userIdentity: string | null | undefined): Role | null {
  if (!userIdentity) return null;
  const slash = userIdentity.indexOf('/');
  if (slash < 0) return null;
  const role = userIdentity.slice(0, slash);
  return (ROLES as string[]).includes(role) ? (role as Role) : null;
}

// SDK 2.4.5 の Participant 型では userIdentity は deprecated（後継 userKey）。
// どちらに値が乗るかは実機検証項目 V5 のため、両方を読む。
export function participantRole(u: { userIdentity?: string; userKey?: string }): Role | null {
  return parseIdentityRole(u.userIdentity) ?? parseIdentityRole(u.userKey);
}

// ミラールーム可視性: observer は panelist からのみ不可視。
// 役割を判別できない参加者（null）は「隠さない」側に倒す。
export function isVisibleTo(viewer: Role, participant: Role | null): boolean {
  if (participant !== 'observer') return true;
  return viewer !== 'panelist';
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `pnpm vitest run lib/zoom/identity.test.ts`
Expected: PASS（3 describe / 7 tests）

- [ ] **Step 5: 全テスト + lint を実行**

Run: `pnpm test && pnpm lint`
Expected: 既存テスト含め全て PASS

- [ ] **Step 6: Commit**

```bash
git add lib/zoom/identity.ts lib/zoom/identity.test.ts
git commit -m "[#5317] Issue #4: role-encoded identity + visibility matrix"
```

---

### Task 2: `/api/token` — サーバー側で役割を identity に埋め込む

**Files:**
- Modify: `app/api/token/route.ts:15-27`

**Interfaces:**
- Consumes: `encodeIdentity`（Task 1）
- Produces: `/api/token` の JWT `user_identity` が `role/base` 形式になる（クライアント API は不変: body は従来通り `session_name`/`user_identity`/`role`）

- [ ] **Step 1: route を修正**

`app/api/token/route.ts` — import に `encodeIdentity` を追加し、`buildVideoSdkJwt` へ渡す identity をエンコードする:

```ts
import { NextResponse } from 'next/server';
import { buildVideoSdkJwt } from '@/lib/zoom/token';
import { ROLES, canRecord, type Role } from '@/lib/zoom/roles';
import { encodeIdentity } from '@/lib/zoom/identity';
```

L16-18 の body 解釈部の直後、`buildVideoSdkJwt` 呼び出しを次のように変更:

```ts
  const body = await request.json().catch(() => ({}));
  const sessionName: string = body.session_name ?? 'interview-poc';
  const role: Role = ROLES.includes(body.role) ? body.role : 'panelist';
  // 役割はサーバー署名の user_identity に埋め込む（ミラールーム: 他参加者が役割を判別する唯一のチャネル）
  const userIdentity = encodeIdentity(role, body.user_identity ?? `user-${Date.now()}`);
```

（元の `const userIdentity: string = body.user_identity ?? ...` 行は削除。`role` の宣言が `userIdentity` より先に来る点に注意。）

- [ ] **Step 2: ビルドと既存テストが通ることを確認**

Run: `pnpm test && pnpm build`
Expected: PASS（token.test.ts は `buildVideoSdkJwt` を直接テストしており不変）

- [ ] **Step 3: Commit**

```bash
git add app/api/token/route.ts
git commit -m "[#5317] Issue #4: encode role into user_identity server-side"
```

---

### Task 3: `ObserverAudio` — 受信専用音声（V1）

**Files:**
- Create: `app/room/[sessionName]/ObserverAudio.tsx`
- Modify: `app/room/[sessionName]/RoomBody.tsx:21-23`

**Interfaces:**
- Consumes: `stream.startAudio({ speakerOnly: true })`（Zoom SDK）
- Produces: `<ObserverAudio stream={stream} />`。data-testid: `observer-audio` / `btn-observer-audio` / `observer-audio-on`（Task 5 のハーネスが参照）

備考: リポジトリに React コンポーネントの unit テスト基盤（jsdom）はない。既存パターンに従い、検証は Task 5 のハーネスと手動確認で行う。

- [ ] **Step 1: コンポーネントを作成**

`app/room/[sessionName]/ObserverAudio.tsx`:

```tsx
'use client';
import { useState } from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { stream: any };

// observer の受信専用音声（V1）。speakerOnly: true でマイクを接続せず join する。
// autoplay 制約があるためクリックジェスチャー起点のボタンにする（Safari は autoStartAudioInSafari が別途必要）。
export function ObserverAudio({ stream }: Props) {
  const [state, setState] = useState<'idle' | 'starting' | 'on' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setState('starting'); setError(null);
    try {
      await stream.startAudio({ speakerOnly: true });
      setState('on');
    } catch (e) { setError(String(e)); setState('error'); }
  }

  return (
    <div data-testid="observer-audio" style={{ fontSize: 13 }}>
      {state === 'on'
        ? <span data-testid="observer-audio-on">音声受信中（受信専用・マイク未接続）</span>
        : <button data-testid="btn-observer-audio" onClick={start} disabled={state === 'starting'}>
            {state === 'starting' ? '接続中…' : '音声を受信'}
          </button>}
      {error && <p style={{ color: 'red' }}>音声受信エラー: {error}</p>}
    </div>
  );
}
```

- [ ] **Step 2: RoomBody へ配線**

`app/room/[sessionName]/RoomBody.tsx` — import を追加:

```tsx
import { ObserverAudio } from './ObserverAudio';
```

L21-23 の observer 分岐を次に変更:

```tsx
      {canBroadcast(role)
        ? <ControlBar client={client} stream={stream} />
        : (
          <div>
            <p data-testid="observer-note" style={{ fontSize: 12, color: '#666' }}>観覧モード（オブザーバー）：視聴のみ。</p>
            <ObserverAudio stream={stream} />
          </div>
        )}
```

- [ ] **Step 3: ビルド確認**

Run: `pnpm lint && pnpm build`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add app/room/[sessionName]/ObserverAudio.tsx app/room/[sessionName]/RoomBody.tsx
git commit -m "[#5317] Issue #4: observer receive-only audio (speakerOnly)"
```

---

### Task 4: 可視性フィルタリング（V2/V4）— ParticipantList + 各所のガード

**Files:**
- Create: `app/room/[sessionName]/ParticipantList.tsx`
- Modify: `app/room/[sessionName]/RoomBody.tsx`（ParticipantList 追加 + VideoGrid へ role 渡し）
- Modify: `app/room/[sessionName]/VideoGrid.tsx`（render の可視性ガード）
- Modify: `app/room/[sessionName]/RoomClient.tsx:42`（joining 中の参加者数もフィルタ）
- Modify: `app/room/[sessionName]/ModeratorControls.tsx`（👁 バッジ）

**Interfaces:**
- Consumes: `isVisibleTo` / `participantRole`（Task 1）
- Produces: data-testid: `participant-list` / `participant-<userId>` / `observer-badge-<userId>`（Task 5 のハーネスが参照）。`VideoGrid` の Props は `{ client, stream, role }` に変わる

- [ ] **Step 1: ParticipantList を作成**

`app/room/[sessionName]/ParticipantList.tsx`:

```tsx
'use client';
import { useEffect, useState } from 'react';
import { isVisibleTo, participantRole } from '@/lib/zoom/identity';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; role: Role };
type Row = { userId: number; displayName: string; role: Role | null; isSelf: boolean };

// 全ロール共通の参加者一覧。可視性マトリクスで filter するため、
// panelist の一覧には observer が現れない（V2）。moderator には 👁 バッジ付きで見える（V4）。
export function ParticipantList({ client, role }: Props) {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    const refresh = () => {
      const me = client.getCurrentUserInfo()?.userId;
      setRows(client.getAllUser()
        .map((u: any): Row => ({
          userId: u.userId,
          displayName: u.displayName,
          role: participantRole(u),
          isSelf: u.userId === me,
        }))
        .filter((r: Row) => r.isSelf || isVisibleTo(role, r.role)));
    };
    refresh();
    client.on('user-added', refresh);
    client.on('user-removed', refresh);
    client.on('user-updated', refresh);
    return () => {
      client.off('user-added', refresh);
      client.off('user-removed', refresh);
      client.off('user-updated', refresh);
    };
  }, [client, role]);

  return (
    <section data-testid="participant-list" style={{ padding: 8, border: '1px solid #ccc', borderRadius: 4, fontSize: 13 }}>
      <strong>参加者（{rows.length}）</strong>
      <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
        {rows.map((r) => (
          <li key={r.userId} data-testid={`participant-${r.userId}`}>
            {r.displayName}
            {r.role === 'observer' && <span data-testid={`observer-badge-${r.userId}`}> 👁観察者</span>}
            {r.isSelf && '（自分）'}
          </li>
        ))}
      </ul>
    </section>
  );
}
```

- [ ] **Step 2: VideoGrid に可視性ガードを追加**

`app/room/[sessionName]/VideoGrid.tsx` — Props と import を変更:

```tsx
'use client';
import { useEffect, useRef } from 'react';
import { isVisibleTo, participantRole } from '@/lib/zoom/identity';
import type { Role } from '@/lib/zoom/roles';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; stream: any; role: Role };
```

関数シグネチャを `export function VideoGrid({ client, stream, role }: Props)` に変更し、`render` の先頭にガードを追加:

```tsx
    async function render(userId: number) {
      if (cells.has(userId)) return;
      // 防御: observer は publish しない建前だが、バグで publish されても panelist のグリッドには出さない
      const u = client.getAllUser().find((x: any) => x.userId === userId);
      if (u && !isVisibleTo(role, participantRole(u))) return;
      const el = await stream.attachVideo(userId, 3 /* VideoQuality_360P */);
      ...（以降は既存のまま）
```

`useEffect` の依存配列を `[client, stream, role]` に変更。

- [ ] **Step 3: RoomBody へ配線**

`app/room/[sessionName]/RoomBody.tsx`:

```tsx
import { ParticipantList } from './ParticipantList';
```

`<VideoGrid client={client} stream={stream} />` を `<VideoGrid client={client} stream={stream} role={role} />` に変更し、その直後に追加:

```tsx
      <ParticipantList client={client} role={role} />
```

- [ ] **Step 4: RoomClient の参加者数をフィルタ**

`app/room/[sessionName]/RoomClient.tsx` — import を追加:

```tsx
import { isVisibleTo, participantRole } from '@/lib/zoom/identity';
```

L42 の `recount` を変更:

```tsx
        const recount = () => setCount(
          c.getAllUser().filter((u: any) => isVisibleTo(role, participantRole(u))).length,
        );
```

- [ ] **Step 5: ModeratorControls に 👁 バッジ**

`app/room/[sessionName]/ModeratorControls.tsx` — import を追加:

```tsx
import { participantRole } from '@/lib/zoom/identity';
import type { Role } from '@/lib/zoom/roles';
```

型 `U` と `refresh` の map を変更:

```tsx
type U = { userId: number; displayName: string; role: Role | null };
```

```tsx
        .map((u: any) => ({ userId: u.userId, displayName: u.displayName, role: participantRole(u) })));
```

一覧の `<li>` 内、displayName の直後にバッジを追加:

```tsx
            {u.displayName}{u.role === 'observer' && ' 👁観察者'}{' '}
```

- [ ] **Step 6: ビルド + 全テスト確認**

Run: `pnpm test && pnpm lint && pnpm build`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add app/room/[sessionName]/ParticipantList.tsx app/room/[sessionName]/VideoGrid.tsx \
  app/room/[sessionName]/RoomBody.tsx app/room/[sessionName]/RoomClient.tsx \
  app/room/[sessionName]/ModeratorControls.tsx
git commit -m "[#5317] Issue #4: visibility filtering (hide observer from panelist UI)"
```

---

### Task 5: 検証ハーネス `scripts/verify-mirror-room.mjs`

**Files:**
- Create: `scripts/verify-mirror-room.mjs`
- Modify: `package.json:13`（scripts に `verify:mirror-room` 追加）

**Interfaces:**
- Consumes: `window.__zoom`（RoomClient が dev 時に公開済み）、Task 3-4 の data-testid、`/room/<session>?name=<n>&role=<r>` URL
- Produces: `docs/samples/mirror-room-samples.json`（V1〜V6 の実測値）、コンソールに PASS/FAIL サマリ

前提: `pnpm dev` を別プロセスで起動済み・`.env` に ZOOM_SDK_KEY/SECRET（既存ハーネスと同じ）。

- [ ] **Step 1: package.json に script を追加**

`"verify:connection"` の行の直後に追加:

```json
    "verify:mirror-room": "node scripts/verify-mirror-room.mjs",
```

- [ ] **Step 2: ハーネスを作成**

`scripts/verify-mirror-room.mjs`:

```js
// Issue #4 ミラールーム（observer 不可視化）実機検証ハーネス。
//
// 検証項目（spec: docs/superpowers/specs/2026-07-02-mirror-room-design.md）:
//   V1 observer が startAudio({speakerOnly:true}) でマイク権限なしに音声受信できる
//   V2 panelist の UI（participant-list / video-grid / 参加者数）に observer が現れない
//   V3 observer が moderator/panelist の映像・音声を受信できる
//   V4 moderator の UI に observer が 👁 バッジ付きで表示される
//   V5 remote participant の userIdentity / userKey が読める（役割判別チャネル成立）
//   V6 SDK レベルの漏洩点（panelist にも user-added が届く等）の記録
//
// 前提: `pnpm dev` を別プロセスで起動済み（既定 http://localhost:3000）。
// 実行:  pnpm verify:mirror-room

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SESSION = process.env.SESSION ?? `mirror-${Math.floor(Date.now() / 1000)}`;
const OUT_DIR = new URL('../docs/samples/', import.meta.url);

async function newParticipant(browser, { name, role }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', (m) => {
    const t = m.text();
    if (/error|fail|exception/i.test(t)) console.log(`  [${name} console] ${t}`);
  });
  const url = `${BASE}/room/${encodeURIComponent(SESSION)}?name=${encodeURIComponent(name)}&role=${role}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__zoom && window.__zoom.client, { timeout: 90000 });
  return { context, page, name, role };
}

// 他クライアントから見える participant のスナップショット（V5/V6 用に identity 系を全部拾う）
const snapshotUsers = (p) => p.page.evaluate(() =>
  window.__zoom.client.getAllUser().map((u) => ({
    userId: u.userId, displayName: u.displayName,
    userIdentity: u.userIdentity ?? null, userKey: u.userKey ?? null,
    bVideoOn: !!u.bVideoOn, muted: u.muted ?? null, audio: u.audio ?? null,
    isSpeakerOnly: u.isSpeakerOnly ?? null, isHost: !!u.isHost,
  })));

// panelist 側で observer join 前から user-added イベントを捕捉（V6: SDK レベル漏洩の証拠）
const armUserAddedCapture = (p) => p.page.evaluate(() => {
  window.__userAdded = [];
  window.__zoom.client.on('user-added', (list) => {
    window.__userAdded.push((Array.isArray(list) ? list : [list]).map((u) => ({
      userId: u.userId, displayName: u.displayName,
      userIdentity: u.userIdentity ?? null, userKey: u.userKey ?? null,
    })));
  });
});

// observer 側の音声受信の証拠（V3）: decode 側の audio statistic イベントを数える
const armAudioDecodeCapture = (p) => p.page.evaluate(() => {
  window.__audioDecode = { count: 0, last: null };
  window.__zoom.client.on('audio-statistic-data-change', (payload) => {
    if (payload && payload.type === 'AUDIO_QOS_DATA' && payload.data && payload.data.encoding === false) {
      window.__audioDecode.count++;
      window.__audioDecode.last = payload.data;
    }
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log(`session=${SESSION} base=${BASE}`);
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const result = { session: SESSION, at: new Date().toISOString(), verdicts: {} };

  // --- join: moderator → panelist（先に居る）→ observer（後から入る） ---
  const mod = await newParticipant(browser, { name: 'mod', role: 'moderator' });
  await mod.page.evaluate(async () => {
    const { stream } = window.__zoom;
    await stream.startAudio(); await stream.startVideo();
  });
  const pan = await newParticipant(browser, { name: 'pan', role: 'panelist' });
  await pan.page.evaluate(async () => {
    const { stream } = window.__zoom;
    await stream.startAudio(); await stream.startVideo();
  });
  await armUserAddedCapture(pan);

  const obs = await newParticipant(browser, { name: 'obs', role: 'observer' });
  await armAudioDecodeCapture(obs);

  // --- V1: observer 受信専用音声（UI ボタン経由 = 実際のコードパス） ---
  await obs.page.click('[data-testid="btn-observer-audio"]');
  await obs.page.waitForSelector('[data-testid="observer-audio-on"]', { timeout: 15000 })
    .catch(() => {});
  const obsSelf = await obs.page.evaluate(() => {
    const u = window.__zoom.client.getCurrentUserInfo();
    return { userId: u.userId, isSpeakerOnly: u.isSpeakerOnly ?? null, muted: u.muted ?? null,
      bVideoOn: !!u.bVideoOn, audio: u.audio ?? null };
  });
  const audioOn = await obs.page.locator('[data-testid="observer-audio-on"]').count();
  result.v1 = { started: audioOn > 0, self: obsSelf };
  result.verdicts.V1 = audioOn > 0 && !obsSelf.bVideoOn;

  await sleep(8000); // メディア/イベント/統計の安定待ち

  // --- V5: panelist から observer の identity が読めるか ---
  const panUsers = await snapshotUsers(pan);
  const obsSeenByPan = panUsers.find((u) => u.userId === obsSelf.userId) ?? null;
  result.v5 = { panelistView: panUsers, observerEntry: obsSeenByPan };
  const identitySource = obsSeenByPan?.userIdentity?.startsWith('observer/') ? 'userIdentity'
    : obsSeenByPan?.userKey?.startsWith('observer/') ? 'userKey' : null;
  result.verdicts.V5 = identitySource; // 'userIdentity' | 'userKey' | null(=不成立→フォールバックB検討)

  // --- V2: panelist の UI に observer が現れない ---
  const panListText = await pan.page.locator('[data-testid="participant-list"]').innerText();
  const panGridCells = await pan.page.locator('[data-testid="video-grid"] > div').count();
  result.v2 = { participantListText: panListText, videoGridCells: panGridCells };
  result.verdicts.V2 = !panListText.includes('obs') && panGridCells <= 2; // mod + pan(自己) のみ

  // --- V3: observer が映像・音声を受信できている ---
  const obsGridCells = await obs.page.locator('[data-testid="video-grid"] > div').count();
  const obsAudio = await obs.page.evaluate(() => window.__audioDecode);
  result.v3 = { videoGridCells: obsGridCells, audioDecodeEvents: obsAudio };
  result.verdicts.V3 = obsGridCells >= 2 && obsAudio.count > 0;

  // --- V4: moderator の UI に observer がバッジ付きで見える ---
  const modListText = await mod.page.locator('[data-testid="participant-list"]').innerText();
  const modBadge = await mod.page.locator(`[data-testid="observer-badge-${obsSelf.userId}"]`).count();
  result.v4 = { participantListText: modListText, badgeCount: modBadge };
  result.verdicts.V4 = modListText.includes('obs') && modBadge > 0;

  // --- V6: SDK レベル漏洩の記録（panelist にも user-added は届く） ---
  const panUserAdded = await pan.page.evaluate(() => window.__userAdded);
  result.v6 = {
    panelistUserAddedEvents: panUserAdded,
    note: 'アプリ UI 層秘匿の限界の証拠: SDK イベント上は observer が panelist クライアントにも届く',
  };
  result.verdicts.V6 = panUserAdded.flat().some((u) => u.userId === obsSelf.userId);

  await browser.close();

  await mkdir(OUT_DIR, { recursive: true });
  const out = new URL('mirror-room-samples.json', OUT_DIR);
  await writeFile(out, JSON.stringify(result, null, 2));
  console.log('\n=== verdicts ===');
  for (const [k, v] of Object.entries(result.verdicts)) console.log(`${k}: ${JSON.stringify(v)}`);
  console.log(`\nwrote ${out.pathname}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 3: lint 確認とコミット**

Run: `pnpm lint`
Expected: PASS

```bash
git add scripts/verify-mirror-room.mjs package.json
git commit -m "[#5317] Issue #4: mirror-room live verification harness"
```

---

### Task 6: 実機検証の実行と知見の記録

**Files:**
- Create: `docs/mirror-room.md`
- Create: `docs/samples/mirror-room-samples.json`（ハーネス出力）
- Modify: `docs/parity-matrix.md`（行 #10 追加）
- Modify: `docs/cannot-reproduce.md`（サーバーレベル不可視参加者を追記）
- Modify: `README.md`（verify:mirror-room の実行方法）

**Interfaces:**
- Consumes: Task 5 のハーネスと出力 JSON
- Produces: Issue #4 の一次知見ドキュメント一式

- [ ] **Step 1: dev サーバーを起動してハーネスを実行**

Run（ターミナル1）: `pnpm dev`
Run（ターミナル2）: `pnpm verify:mirror-room`
Expected: `=== verdicts ===` に V1〜V6 が出力され、`docs/samples/mirror-room-samples.json` が生成される。

判定の読み方:
- `V5: null` の場合 → 役割判別チャネル不成立。スペックのフォールバック案 B（displayName プレフィックス）へ切り替える必要がある。**ここで実装を止めてユーザーへ報告する**（計画の前提が崩れるため）。
- `V1: false` で `result.v1.self` にエラーが記録されている場合 → speakerOnly 非対応の可能性。同じく報告。
- V2/V3/V4 の false は実装バグの可能性が高い。`result` の生データで原因を特定してから修正する。

- [ ] **Step 2: `docs/mirror-room.md` に知見を記録**

以下の骨子で、`mirror-room-samples.json` の実測値を引用しながら書く（各節は JSON の同名キーを一次資料とする）:

```markdown
# ミラールーム検証（Issue #4: observer 不可視化）一次知見

対象: @zoom/videosdk 2.4.5 / 検証日: <実行日> / ハーネス: `pnpm verify:mirror-room`
スペック: `docs/superpowers/specs/2026-07-02-mirror-room-design.md`

## 結論

<V1〜V6 の verdicts を表で要約し、「アプリ UI 層のミラールームは成立するか」を一言で>

## V1: 受信専用音声（speakerOnly）
<v1 の実測値: startAudio({speakerOnly:true}) の成否、isSpeakerOnly が peers からどう見えたか（v5.observerEntry.isSpeakerOnly）>

## V2: panelist UI からの不可視
<v2 の実測値: participant-list の内容、video-grid セル数>

## V3: observer のメディア受信
<v3 の実測値: グリッドセル数、audio decode イベント数と QoS 値>

## V4: moderator からの可視性
<v4 の実測値>

## V5: 役割判別チャネル（userIdentity / userKey）
<verdicts.V5 の値。どちらのフィールドに JWT user_identity が乗ったか。35 文字制限に関する観察>

## V6: SDK レベルの漏洩点（アプリ UI 層秘匿の限界）
- panelist クライアントにも observer の `user-added` が届く（v6 の実測ペイロード引用）
- `getAllUser()` / devtools で列挙可能
- <その他観察されたもの: セッション情報、参加者数 API 等>

## V7: チャットによる露呈（記録のみ）
observer が Zoom ネイティブチャットで発言すると全員に sender が見え存在が露呈する。
Issue #3 で「チャットは ActionCable/自社基盤を継続」が推奨済みのため、本番構成では該当しない。

## livekit との対比
livekit は `ParticipantPermission.hidden` でサーバーレベルの不可視参加者をネイティブ提供。
Zoom Video SDK に相当機能はなく、アプリ UI 層の秘匿のみ（本検証の方式）。
```

- [ ] **Step 3: parity-matrix / cannot-reproduce / README を更新**

`docs/parity-matrix.md` の表末尾に行を追加（ステータスと備考は実測結果に合わせて調整）:

```markdown
| 10 | ミラールーム（不可視 observer） | token の `hidden` permission で**サーバーレベル**に不可視化 | **アプリ UI 層**で秘匿: JWT `user_identity` に役割埋め込み→可視性マトリクスで UI filter + `startAudio({speakerOnly:true})` 受信専用音声 | ⚠️ | やや増 | SDK レベルの不可視参加者機能なし。SDK イベント上は panelist にも observer が届く（→ `mirror-room.md` V6）。実査は自社アプリ UI のみ見る前提で実用上秘匿可 |
```

`docs/cannot-reproduce.md` に追記:

```markdown
## サーバーレベルの不可視参加者（livekit `ParticipantPermission.hidden` 相当）

Zoom Video SDK には参加者を他参加者から SDK レベルで隠す機能がない。
observer は通常参加者として join し、全クライアントの `user-added` / `getAllUser()` に現れる。
再現はアプリ UI 層のフィルタリングのみ（→ `docs/mirror-room.md`）。devtools を開けば存在は分かる。
```

`README.md` の verify コマンド一覧（`verify:connection` 記載箇所）に追記:

```markdown
- `pnpm verify:mirror-room` — Issue #4 ミラールーム検証（要 `pnpm dev` 起動、実 Zoom 接続）
```

- [ ] **Step 4: 手動 3 ブラウザ確認（最終目視）**

`pnpm dev` を起動し、3 つのブラウザウィンドウで同一セッションに join して目視確認:
- moderator: `http://localhost:3000/room/mirror-manual?name=司会&role=moderator`
- panelist: `http://localhost:3000/room/mirror-manual?name=対象者&role=panelist`
- observer: `http://localhost:3000/room/mirror-manual?name=観察者&role=observer`

確認: panelist の参加者一覧に「観察者」が出ない / moderator には 👁 付きで出る / observer で「音声を受信」を押すと相手の声が聞こえマイク権限プロンプトが出ない。

- [ ] **Step 5: 全テスト実行と Commit**

Run: `pnpm test && pnpm lint && pnpm build`
Expected: PASS

```bash
git add docs/mirror-room.md docs/samples/mirror-room-samples.json \
  docs/parity-matrix.md docs/cannot-reproduce.md README.md
git commit -m "[#5317] Issue #4: mirror-room verification findings"
```
