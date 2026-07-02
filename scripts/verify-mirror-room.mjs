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

  try {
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
  } finally {
    await browser.close();
  }

  await mkdir(OUT_DIR, { recursive: true });
  const out = new URL('mirror-room-samples.json', OUT_DIR);
  await writeFile(out, JSON.stringify(result, null, 2));
  console.log('\n=== verdicts ===');
  for (const [k, v] of Object.entries(result.verdicts)) console.log(`${k}: ${JSON.stringify(v)}`);
  console.log(`\nwrote ${out.pathname}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
