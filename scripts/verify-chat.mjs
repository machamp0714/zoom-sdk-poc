// Issue #3 チャット検証ハーネス（実 Zoom インフラに対する 2〜3 参加者の送受信計測）。
//
// 検証する問い:
//   A. Chat client `sendToAll` の全体送受信が動くか（受信ペイロード形 / broadcast の receiver）
//   B. Chat client `send(text, userId)` の宛先限定送信が動くか（private 相当の基礎）
//   C. Command channel `send` の送受信が動くか（Chat との使い分け比較）
//   D. 権限: getPrivilege / getReceivers / setPrivilege(NoOne) で participant 送信が止まるか
//   E. 添付: isFileTransferEnabled / getFileTransferSetting / sendFile の可否
//   F. 永続化: 後から join した参加者の getHistory に過去メッセージが載るか（= サーバ履歴の有無）
//
// 前提: `pnpm dev` を別プロセスで起動済み（既定 http://localhost:3000）。
// 実行:  node scripts/verify-chat.mjs
// 成果物: docs/samples/chat-samples.json

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SESSION = process.env.SESSION ?? `chat-${Math.floor(Date.now() / 1000)}`;
const OUT_DIR = new URL('../docs/samples/', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  // 生の受信ペイロードを捕捉するリスナを仕込む（ChatPanel とは別に raw を貯める）。
  await page.evaluate(() => {
    const { client } = window.__zoom;
    window.__chat = { rx: [], cmd: [], me: client.getCurrentUserInfo ? client.getCurrentUserInfo() : null };
    client.on('chat-on-message', (p) => window.__chat.rx.push(p));
    client.on('command-channel-message', (p) => window.__chat.cmd.push(p));
  });
  return { context, page, name, role };
}

const me = (p) => p.page.evaluate(() => window.__chat.me);
const rx = (p) => p.page.evaluate(() => window.__chat.rx);
const cmd = (p) => p.page.evaluate(() => window.__chat.cmd);

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  console.log(`session=${SESSION} base=${BASE}`);
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });

  const out = { session: SESSION, base: BASE, sdk: '@zoom/videosdk@2.4.5', tests: {} };
  try {
    const alice = await newParticipant(browser, { name: 'Alice', role: 'moderator' });
    const bob = await newParticipant(browser, { name: 'Bob', role: 'panelist' });
    await sleep(4000); // 双方が in-session になるまで待つ
    const aliceMe = await me(alice);
    const bobMe = await me(bob);
    console.log('  Alice userId:', aliceMe?.userId, 'Bob userId:', bobMe?.userId);
    out.users = { alice: aliceMe, bob: bobMe };

    // ── A. Chat sendToAll（全体） ────────────────────────────────
    console.log('A. chat.sendToAll …');
    out.tests.A_sendToAll = await alice.page.evaluate(async () => {
      const chat = window.__zoom.client.getChatClient();
      const r = await chat.sendToAll(JSON.stringify({ t: 'mnd1', c: 'public', k: 'text', b: 'hello-all' }));
      return r instanceof Error ? { error: String(r) } : { ok: true, sent: r };
    });
    await sleep(2500);
    out.tests.A_bobReceived = await rx(bob);

    // ── B. Chat send(text, userId)（宛先限定 = private 基礎） ──────
    console.log('B. chat.send(text, bobUserId) …');
    out.tests.B_targetedSend = await alice.page.evaluate(async (uid) => {
      const chat = window.__zoom.client.getChatClient();
      const r = await chat.send(JSON.stringify({ t: 'mnd1', c: 'private', k: 'text', b: 'hi-bob-only' }), uid);
      return r instanceof Error ? { error: String(r) } : { ok: true, sent: r };
    }, bobMe?.userId);
    await sleep(2500);
    out.tests.B_bobReceivedAll = await rx(bob); // 直近で private が増えているはず

    // ── C. Command channel ───────────────────────────────────────
    console.log('C. commandChannel.send …');
    out.tests.C_commandSend = await alice.page.evaluate(async () => {
      const cc = window.__zoom.client.getCommandClient();
      const r = await cc.send(JSON.stringify({ t: 'mnd1', c: 'public', k: 'text', b: 'cmd-broadcast' }));
      return r instanceof Error ? { error: String(r) } : { ok: true, sent: r };
    });
    await sleep(2500);
    out.tests.C_bobCmdReceived = await cmd(bob);

    // ── D. 権限 / 受信者情報 ─────────────────────────────────────
    console.log('D. privilege & receivers …');
    out.tests.D_aliceChatMeta = await alice.page.evaluate(() => {
      const chat = window.__zoom.client.getChatClient();
      const safe = (f) => { try { return f(); } catch (e) { return { err: String(e) }; } };
      return {
        privilege: safe(() => chat.getPrivilege()),
        receivers: safe(() => chat.getReceivers()),
        historyLen: safe(() => chat.getHistory().length),
      };
    });
    // host が NoOne に設定 → participant(Bob) の送信が止まるか
    out.tests.D_setNoOne = await alice.page.evaluate(async () => {
      const chat = window.__zoom.client.getChatClient();
      try { const r = await chat.setPrivilege(4 /* NoOne */); return r instanceof Error ? { error: String(r) } : { ok: true }; }
      catch (e) { return { error: String(e) }; }
    });
    await sleep(1500);
    out.tests.D_bobSendUnderNoOne = await bob.page.evaluate(async () => {
      const chat = window.__zoom.client.getChatClient();
      // 注意: 権限不足時は resolve(Error) ではなく reject される版がある → 両方を捕捉する。
      try {
        const r = await chat.sendToAll('should-be-blocked');
        if (r instanceof Error) return { blocked: true, via: 'resolved-error', detail: String(r) };
        return { blocked: false, sent: r };
      } catch (e) {
        return { blocked: true, via: 'rejected', detail: typeof e === 'object' ? JSON.stringify(e, Object.getOwnPropertyNames(e || {})) : String(e) };
      }
    });
    // 元に戻す
    await alice.page.evaluate(async () => { try { await window.__zoom.client.getChatClient().setPrivilege(1 /* All */); } catch {} });

    // ── E. 添付 ──────────────────────────────────────────────────
    console.log('E. file transfer …');
    out.tests.E_fileTransfer = await alice.page.evaluate(async (uid) => {
      const chat = window.__zoom.client.getChatClient();
      const safe = (f) => { try { return f(); } catch (e) { return { err: String(e) }; } };
      const meta = { enabled: safe(() => chat.isFileTransferEnabled()), setting: safe(() => chat.getFileTransferSetting()) };
      try {
        const file = new File([new Blob(['poc attachment'], { type: 'text/plain' })], 'poc.txt', { type: 'text/plain' });
        const r = await chat.sendFile(file, uid);
        meta.sendFile = r instanceof Error ? { error: String(r) } : { ok: true, type: typeof r };
      } catch (e) { meta.sendFile = { error: String(e) }; }
      return meta;
    }, bobMe?.userId);

    // ── F. 永続化: 後から join した Carol に履歴が載るか ──────────
    console.log('F. late joiner history (persistence) …');
    const carol = await newParticipant(browser, { name: 'Carol', role: 'observer' });
    await sleep(3500);
    out.tests.F_carolHistory = await carol.page.evaluate(() => {
      const chat = window.__zoom.client.getChatClient();
      try { return { historyLen: chat.getHistory().length, history: chat.getHistory(), rxLen: window.__chat.rx.length }; }
      catch (e) { return { err: String(e) }; }
    });
    out.tests.F_aliceHistoryLen = await alice.page.evaluate(() => {
      try { return window.__zoom.client.getChatClient().getHistory().length; } catch (e) { return String(e); }
    });
  } catch (e) {
    out.fatalError = String(e?.stack || e);
    console.error('FATAL:', e);
  } finally {
    await browser.close();
  }

  const file = new URL('chat-samples.json', OUT_DIR);
  await writeFile(file, JSON.stringify(out, null, 2));
  console.log(`\nWrote ${file.pathname}`);
  if (out.fatalError) process.exitCode = 1;
}

main();
