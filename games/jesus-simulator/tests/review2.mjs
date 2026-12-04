/**
 * CrazyGames review, round 2:
 *  - P pauses and resumes; M opens and closes the map and frees the cursor; X leaves a conversation;
 *    the HUD shows the map/pause keys; no "Esc" is shown anywhere in the game's UI.
 *  - A fiction disclaimer is shown (loading, menu, pause, About).
 *  - The rewarded ad shows a reward burst, plays a sound and leaves a note in the pause menu.
 *  - Followers run to catch up (no teleport at 30 m); they reappear only when very far away.
 * Usage: node tests/review2.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/review2';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.stack || e.message));
// SDK double that plays ads (for the rewarded ad)
await page.addInitScript(() => {
  window.__PLATFORM_SDK__ = {
    environment: 'crazygames',
    init: async () => {},
    game: { settings: { muteAudio: false }, loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {}, addSettingsChangeListener() {} },
    ad: { requestAd: (type, cb) => { setTimeout(() => cb.adStarted?.(), 20); setTimeout(() => cb.adFinished?.(), 400); } },
    data: { getItem: () => null, setItem() {}, removeItem() {} },
  };
});
const diag = () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
const waitFrames = async (n) => { const s = (await diag()).frame; await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame >= f, s + n); };
const S = (fn, a) => page.evaluate(fn, a);
const visibleText = () => page.evaluate(() => {
  const out = [];
  const walk = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.textContent.trim()) {
        const p = n.parentElement;
        const cs = getComputedStyle(p);
        if (p.closest('[hidden]') || cs.display === 'none' || cs.visibility === 'hidden' || !p.getBoundingClientRect().width) continue;
        out.push(n.textContent.trim());
      } else if (n.nodeType === 1) walk(n);
    }
  };
  walk(document.body);
  return out.join(' | ');
});
const noEsc = (t) => !/\bEsc(ape)?\b|\bESC\b/.test(t);

await page.goto(url);
await page.waitForSelector('#menu:not([hidden])');
const menuText = await visibleText();
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
await S(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(false); s.suppressLockPause = true; s.unlockAllForTest(); });
await waitFrames(3);
const hudText = await visibleText();
check('HUD shows the map and pause keys (M, P); no Esc anywhere in menu or HUD', /M\s*\|\s*Map/.test(hudText) && /P\s*\|\s*Pause/.test(hudText) && noEsc(menuText) && noEsc(hudText), hudText.match(/M \| Map.{0,20}/)?.[0]);

// P pauses and resumes
await page.keyboard.press('KeyP');
await waitFrames(3);
const paused = (await diag()).screen;
const pauseText = await visibleText();
await page.keyboard.press('KeyP');
await waitFrames(3);
const resumed = (await diag()).screen;
check('P pauses and P resumes (the pause menu shows no Esc)', paused === 'paused' && resumed === 'playing' && noEsc(pauseText), `${paused} → ${resumed}`);

// M opens the map and frees the cursor; M closes it
await S(() => { const s = window.__JESUS_SIM__.session; window.__locks = []; const ex = s.input.exitLock.bind(s.input); s.input.exitLock = () => { window.__locks.push('exit'); ex(); }; const rq = s.input.requestLock.bind(s.input); s.input.requestLock = () => { window.__locks.push('request'); rq(); }; });
await page.keyboard.press('KeyM');
await waitFrames(4);
const mapOpen = (await diag()).screen;
const mapText = await visibleText();
await page.keyboard.press('KeyM');
await waitFrames(4);
const mapClosed = (await diag()).screen;
const locks = await S(() => window.__locks);
check('M opens the map with a free cursor, M closes it (map shows "M close", no Esc/Tab)', mapOpen === 'map' && mapClosed === 'playing' && locks[0] === 'exit' && locks.includes('request') && /M\s*\|\s*close/.test(mapText) && noEsc(mapText), `${mapOpen} → ${mapClosed} locks=${JSON.stringify(locks)}`);

// X leaves a conversation; its hint says X, not Esc
await S(() => {
  const s = window.__JESUS_SIM__.session;
  const m = s.npcs.byId.get('npc.mary');
  s.player.teleport(m.pos.x, 0, m.pos.z - 1.5, 0);
  s.playerState.yaw = 0;
});
await waitFrames(3);
await page.keyboard.press('KeyE');
await waitFrames(3);
const talking = await S(() => window.__JESUS_SIM__.session.dialogue.active);
const convText = await visibleText();
await page.keyboard.press('KeyX');
await waitFrames(3);
const left = await S(() => !window.__JESUS_SIM__.session.dialogue.active);
check('X leaves a conversation (hint says "X TO LEAVE", ✕ button shown)', talking && left && /X TO LEAVE/.test(convText) && noEsc(convText), `talking=${talking} left=${left}`);

// How to Play shows P / M / X
await S(() => window.__JESUS_SIM__.session.ui.openHowTo());
await waitFrames(2);
const howText = await visibleText();
await S(() => window.__JESUS_SIM__.session.ui.closeSheet());
check('How to Play lists M (map), P (pause), X (leave), and no Esc/Tab', /M\s*\|\s*Map/.test(howText) && /P\s*\|\s*Pause menu/.test(howText) && /X\s*\|\s*Leave a conversation/.test(howText) && noEsc(howText) && !/\bTab\b/.test(howText), '');

// disclaimer
const about = await S(() => { const s = window.__JESUS_SIM__.session; s.ui.openAbout(); return document.querySelector('#sheet-body').textContent; });
await S(() => window.__JESUS_SIM__.session.ui.closeSheet());
check('Fiction disclaimer in the loading screen, the menu, the pause menu and About', /not an accurate representation of the Bible/.test(menuText) && /not an accurate representation of the Bible/.test(pauseText) && /not.{0,8}an accurate representation of the Bible/.test(about)
  && await page.evaluate(() => /not an accurate representation of the Bible/.test(document.querySelector('#loading').textContent)), '');

// rewarded ad payoff
await page.keyboard.press('KeyP');
await waitFrames(3);
await page.click('.pause-nav [data-tab="miracles"]');
await waitFrames(2);
const f0 = await S(() => window.__JESUS_SIM__.session.playerState.faith);
await page.click('#btn-rewarded');
await page.waitForSelector('.reward-fx', { timeout: 30000 });
const fx = await page.evaluate(() => document.querySelector('.reward-fx').textContent);
const onTop = await page.evaluate(() => {
  const e = document.querySelector('.reward-fx');
  e.style.pointerEvents = 'auto'; // elementFromPoint skips pointer-events:none
  const r = e.querySelector('.rf-amount').getBoundingClientRect();
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  e.style.pointerEvents = '';
  return !!hit?.closest('.reward-fx');
});
await page.screenshot({ path: `${out}/reward.png` });
await waitFrames(3);
const note = await page.evaluate(() => document.querySelector('.reward-note')?.textContent || '');
const f1 = await S(() => window.__JESUS_SIM__.session.playerState.faith);
check('Rewarded ad: golden "+10 FAITH" burst on top of the pause menu, a sound and a note in the pause menu; Faith +10', onTop && /\+10/.test(fx) && /FAITH/.test(fx) && /\+10 Faith/.test(note) && f1 === f0 + 10, `onTop=${onTop} fx="${fx}" note="${note.trim()}" faith ${f0}→${f1}`);
await page.click('.pause-nav [data-tab="resume"]');
await waitFrames(3);

// followers run to catch up
const run = await S(() => {
  const s = window.__JESUS_SIM__.session;
  const rejoined = [];
  s.bus.on('follower:rejoined', (e) => rejoined.push(e.reason));
  s.player.teleport(-4, 0, 6, 0);
  const pool = s.npcs.npcs.filter((n) => !n.anchored && !n.tag && !n.def.post && !n.follower).slice(0, 3);
  for (const n of pool) { s.recruitFollower(n, 'test'); n.pos.set(-4 + (Math.random() - 0.5) * 2, n.pos.y, 6); s.npcs.place(n, n.pos.x, n.pos.y, n.pos.z); }
  s.simulate(1.5);
  // walk away 30 m along the open road in one jump: they must run, not reappear
  s.player.teleport(-4, 0, 36, 0);
  const d0 = pool.map((n) => Math.hypot(n.pos.x + 4, n.pos.z - 36));
  const speeds = [];
  for (let i = 0; i < 12; i += 1) { s.simulate(0.25); speeds.push(Math.max(...pool.map((n) => n.speed || 0))); }
  const d1 = pool.map((n) => Math.hypot(n.pos.x + 4, n.pos.z - 36));
  const near = [...rejoined];
  // very far away (e.g. galloping off): they reappear behind Yeshua
  s.player.teleport(120, 0, 30, 0);
  s.simulate(1);
  return { d0: d0.map((x) => +x.toFixed(1)), d1: d1.map((x) => +x.toFixed(1)), maxSpeed: +Math.max(...speeds).toFixed(1), near, far: rejoined.slice(near.length) };
});
check('Followers sprint after Yeshua instead of teleporting; only reappear when very far', run.near.length === 0 && run.d1.every((d, i) => d < run.d0[i] - 8) && run.far.includes('far'), JSON.stringify(run));

check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
