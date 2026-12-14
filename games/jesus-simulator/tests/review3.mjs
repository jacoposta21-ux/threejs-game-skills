/**
 * CrazyGames review, round 3:
 *  - the edge direction indicator is a clear arrow;
 *  - "Start a new game" with progress asks for confirmation;
 *  - midgame ads at clear breaks (no timer of our own): Continue / Start new game from the menu,
 *    a "mission complete" card that stops play before the ad, a chapter card, the arrest card's E;
 *  - Walk on Water ending over deep water: Yeshua swims (no teleport);
 *  - rewarded videos: a prominent +10 Faith card with a 90 s cooldown, fast travel from the map,
 *    "ask for mercy" while wanted;
 *  - the world map is drawn at its displayed resolution (labels stay ~14 CSS px).
 * An SDK test double records ad requests and plays each "ad" for 0.3 s.
 * Usage: node tests/review3.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/review3';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.setDefaultTimeout(600000);
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.stack || e.message));
await page.addInitScript(() => {
  const calls = [];
  window.__sdkCalls = calls;
  window.__PLATFORM_SDK__ = {
    environment: 'crazygames',
    init: async () => {},
    game: { settings: { muteAudio: false }, loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime: () => calls.push('happytime'), addSettingsChangeListener() {} },
    ad: { requestAd: (type, cb) => { calls.push(`ad:${type}`); setTimeout(() => cb.adStarted?.(), 20); setTimeout(() => cb.adFinished?.(), 300); } },
    data: { getItem: (k) => localStorage.getItem(`__t.${k}`), setItem: (k, v) => localStorage.setItem(`__t.${k}`, v), removeItem: (k) => localStorage.removeItem(`__t.${k}`) },
  };
});
const diag = () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
const waitFrames = async (n) => { const s = (await diag()).frame; await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame >= f, s + n); };
const S = (fn, a) => page.evaluate(fn, a);
const ads = () => S(() => window.__sdkCalls.filter((c) => c.startsWith('ad:')));
const waitAdsSettled = () => page.waitForFunction(() => window.__JESUS_SIM__.session.screen !== 'ad');
const setup = () => S(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(false); s.suppressLockPause = true; });

await page.goto(url);
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
await setup();
await waitFrames(3);
const firstPlayAds = await ads();

// ---- 1. edge arrow
// a target straight behind the camera: the marker must sit at the edge as an arrow
const edge = await page.evaluate(async () => {
  const s = window.__JESUS_SIM__.session;
  await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true);
  const c = s.camera;
  const back = c.getWorldDirection(c.position.clone()).multiplyScalar(-30).add(c.position);
  s.ui.measureSafe();
  s.ui.updateWaypoint({ x: back.x, y: back.y, z: back.z }, c, innerWidth, innerHeight, s.playerState.position);
  const w = document.querySelector('#waypoint'); const svg = w.querySelector('.wp-arrow svg'); return { edge: w.classList.contains('edge'), hidden: w.hidden, arrow: !!svg && getComputedStyle(w.querySelector('.wp-arrow')).display !== 'none', rot: svg ? getComputedStyle(svg).transform : '' }; });
await page.screenshot({ path: `${out}/edge-arrow.png` });
await S(() => window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(false));
check('The edge direction indicator is an arrow that rotates toward the objective (not a triangle)', edge.edge && !edge.hidden && edge.arrow && edge.rot !== 'none', JSON.stringify(edge));

// ---- 2. menu: Continue → midgame; Start a new game asks first, then → midgame
await S(() => window.__JESUS_SIM__.session.saveGame());
await page.keyboard.press('KeyP');
await waitFrames(3);
await page.click('.pause-nav [data-tab="quit"]');
await page.waitForSelector('#menu:not([hidden])');
let before = (await ads()).length;
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing' || window.__THREE_GAME_DIAGNOSTICS__?.screen === 'ad');
await waitAdsSettled();
await setup();
const afterContinue = (await ads()).slice(before);
await page.keyboard.press('KeyP');
await waitFrames(3);
await page.click('.pause-nav [data-tab="quit"]');
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-new');
const confirmShown = await page.evaluate(() => !document.querySelector('#sheet').hidden && /start from the beginning/i.test(document.querySelector('#sheet-body').textContent));
await page.screenshot({ path: `${out}/new-game-confirm.png` });
await page.click('#btn-new-cancel');
const stillMenu = (await diag()).screen === 'menu';
before = (await ads()).length;
await page.click('#btn-new');
await page.click('#btn-new-confirm');
await page.waitForFunction(() => ['playing', 'ad'].includes(window.__THREE_GAME_DIAGNOSTICS__?.screen));
await waitAdsSettled();
await setup();
const afterNew = (await ads()).slice(before);
check('Menu: "Start a new game" asks "Are you sure…" (Cancel keeps the menu); Continue and Start new game each call a midgame ad; the very first launch did not',
  confirmShown && stillMenu && afterContinue.includes('ad:midgame') && afterNew.includes('ad:midgame') && !firstPlayAds.includes('ad:midgame'),
  `confirm=${confirmShown} cancel→menu=${stillMenu} continue=${JSON.stringify(afterContinue)} new=${JSON.stringify(afterNew)} first=${JSON.stringify(firstPlayAds)}`);

// ---- 3. mission complete: a card stops play, then the ad, then E continues
await S(() => { const s = window.__JESUS_SIM__.session; s.flags.tut = 0; s.missions.accept('mission.wedding'); s.missions.advance('mission.wedding'); s.missions.advance('mission.wedding'); });
before = (await ads()).length;
await S(() => window.__JESUS_SIM__.session.missions.advance('mission.wedding'));
await waitFrames(3);
const card = await page.evaluate(() => ({ screen: window.__THREE_GAME_DIAGNOSTICS__.screen, visible: !document.querySelector('#break-card').hidden, text: document.querySelector('#break-card').textContent.replace(/\s+/g, ' ').trim() }));
await page.screenshot({ path: `${out}/mission-complete.png` });
const p0 = await S(() => ({ ...window.__JESUS_SIM__.session.playerState.position }));
await page.keyboard.down('KeyW');
await page.waitForFunction(() => document.querySelector('#break-hint') && !document.querySelector('#break-hint').hidden, null, { timeout: 120000 });
await page.keyboard.up('KeyW');
const p1 = await S(() => ({ ...window.__JESUS_SIM__.session.playerState.position }));
const missionAds = (await ads()).slice(before);
await page.keyboard.press('KeyE');
await waitFrames(3);
const resumed = (await diag()).screen;
check('Mission complete: a card stops play (Yeshua cannot move), the midgame ad plays, E continues',
  card.screen === 'break' && card.visible && /MISSION COMPLETE/.test(card.text) && /continue the journey/i.test(card.text) && Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.05 && missionAds.includes('ad:midgame') && resumed === 'playing',
  `card=${JSON.stringify(card)} moved=${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)} ads=${JSON.stringify(missionAds)} → ${resumed}`);

// ---- 4. chapter complete: "Congratulations, a chapter is completed", then the ad
before = (await ads()).length;
await S(() => window.__JESUS_SIM__.session.bus.emit('mission:complete', { missionId: 'mission.explore-nazareth' }));
await waitFrames(3);
const chap = await page.evaluate(() => document.querySelector('#break-card').hidden ? '' : document.querySelector('#break-card').textContent.replace(/\s+/g, ' ').trim());
await page.waitForFunction(() => !document.querySelector('#break-hint').hidden, null, { timeout: 120000 });
const chapAds = (await ads()).slice(before);
await page.keyboard.press('Space');
await waitFrames(3);
check('Chapter complete: a "Congratulations… continue the journey" card, then a midgame ad', /CHAPTER I COMPLETE/.test(chap) && /Congratulations/.test(chap) && chapAds.includes('ad:midgame') && (await diag()).screen === 'playing', `${chap.slice(0, 90)} ads=${JSON.stringify(chapAds)}`);

// ---- 5. arrest: E on the arrest card → midgame ad (no timer of our own)
before = (await ads()).length;
await S(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(true); s.romans.attention.heat = 1.5; s.startArrest({ stars: 1, peak: 1 }); });
await waitFrames(3);
await page.waitForTimeout(1500);
for (let i = 0; i < 20 && (await diag()).screen === 'arrested'; i += 1) { await page.keyboard.press('KeyE'); await waitFrames(3); }
await waitAdsSettled();
const arrestAds = (await ads()).slice(before);
await S(() => window.__JESUS_SIM__.session.romans.setActive(false));
check('Arrest: pressing E on the arrest card calls a midgame ad', arrestAds.includes('ad:midgame'), JSON.stringify(arrestAds));

// ---- 6. swimming instead of the teleport
const swim = await S(() => {
  const s = window.__JESUS_SIM__.session;
  s.unlockAllForTest();
  s.player.teleport(140, 0.1, -12, Math.PI / 2);
  s.miracles.castWaterWalk();
  s.simulate(1);
  const onWater = !!s.playerState.onWater;
  s.miracles.endWaterWalk('expired');
  s.simulate(1.5);
  return { onWater, x: +s.playerState.position.x.toFixed(1), swimming: !!s.playerState.swimming, y: +s.playerState.position.y.toFixed(2) };
});
check('Walk on Water ending over deep water: Yeshua swims where he is (no teleport to the dock)', swim.onWater && swim.swimming && Math.abs(swim.x - 140) < 4 && swim.y > -1.6, JSON.stringify(swim));
await S(() => window.__JESUS_SIM__.session.player.teleport(-9, 0, 4, 0));
await waitFrames(3);

// ---- 7. rewarded: prominent Faith card + 90 s cooldown
await page.keyboard.press('KeyP');
await waitFrames(3);
const badge = await page.evaluate(() => document.querySelector('.pause-nav [data-tab="miracles"]').classList.contains('has-reward'));
await page.click('.pause-nav [data-tab="miracles"]');
await waitFrames(2);
const cardTop = await page.evaluate(() => { const c = document.querySelector('#reward-card'); const r = c?.getBoundingClientRect(); const body = document.querySelector('#pause-body').getBoundingClientRect(); return c ? { top: Math.round(r.top - body.top), h: Math.round(r.height) } : null; });
await page.screenshot({ path: `${out}/reward-card.png` });
const f0 = await S(() => window.__JESUS_SIM__.session.playerState.faith);
await page.click('#btn-rewarded');
await page.waitForFunction(() => /NEXT SIGN IN/.test(document.querySelector('#btn-rewarded')?.textContent || ''), null, { timeout: 60000 });
const cd = await page.evaluate(() => ({ text: document.querySelector('#btn-rewarded').textContent, disabled: document.querySelector('#btn-rewarded').disabled }));
const f1 = await S(() => window.__JESUS_SIM__.session.playerState.faith);
const again = await S(() => window.__JESUS_SIM__.session.rewardedFaith());
await page.screenshot({ path: `${out}/reward-cooldown.png` });
check('Rewarded Faith: a big card at the top of Miracles (and a badge on the tab); after claiming, a cooldown timer and no second claim',
  badge && cardTop && cardTop.top < 120 && cardTop.h > 60 && f1 === f0 + 10 && cd.disabled && /NEXT SIGN IN 1:(2|3)\d/.test(cd.text) && again === 'cooldown',
  `badge=${badge} card=${JSON.stringify(cardTop)} faith ${f0}→${f1} button="${cd.text}" second=${again}`);

// ---- 8. mercy while wanted
await page.click('.pause-nav [data-tab="resume"]');
await waitFrames(3);
await S(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(true); s.romans.attention.heat = 2.5; });
await waitFrames(3);
await page.keyboard.press('KeyP');
await waitFrames(3);
const mercyBtn = await page.evaluate(() => document.querySelector('#btn-mercy')?.textContent || '');
await page.click('#btn-mercy');
await page.waitForFunction(() => window.__JESUS_SIM__.session.romans.attention.stars === 0, null, { timeout: 60000 }).catch(() => {});
const starsAfter = await S(() => window.__JESUS_SIM__.session.romans.attention.stars);
await S(() => window.__JESUS_SIM__.session.romans.setActive(false));
check('While wanted, the pause menu offers "Ask for mercy" (rewarded): Roman Attention cleared', /mercy/i.test(mercyBtn) && starsAfter === 0, `button="${mercyBtn.trim()}" stars after=${starsAfter}`);
await page.click('.pause-nav [data-tab="resume"]').catch(() => {});
await waitFrames(3);

// ---- 9. fast travel from the map (rewarded), and map labels at display resolution
await S(() => window.__JESUS_SIM__.session.player.teleport(2.5, 0, 2.5, 0)); // discover the well…
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__.discovered.includes('landmark.town-well'), null, { timeout: 120000 });
await S(() => window.__JESUS_SIM__.session.player.teleport(-60, 0, 40, 0)); // …and walk away
await waitFrames(3);
await page.keyboard.press('KeyM');
await waitFrames(3);
const map = await page.evaluate(() => { const c = document.querySelector('#worldmap-canvas'); return { css: c.clientWidth, px: c.width, dpr: window.devicePixelRatio, buttons: [...document.querySelectorAll('[data-travel]')].map((b) => b.dataset.travel) }; });
await page.screenshot({ path: `${out}/map-travel.png` });
before = (await ads()).length;
const target = map.buttons.find((b) => b === 'landmark.town-well') || map.buttons[0];
await page.click(`[data-travel="${target}"]`);
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__.screen === 'playing', null, { timeout: 60000 });
await waitFrames(3);
const travelAds = (await ads()).slice(before);
const at = await S(() => ({ ...window.__JESUS_SIM__.session.playerState.position }));
const dist = target === 'landmark.town-well' ? Math.hypot(at.x, at.z) : 0;
check('Map: labels drawn at the displayed size (sharp, ~14 px); fast travel to a discovered place via a rewarded video',
  Math.abs(map.px - Math.round(map.css * Math.min(2, map.dpr))) <= 1 && map.buttons.length >= 1 && travelAds.includes('ad:rewarded') && dist < 9,
  `canvas ${map.px}px for ${map.css} CSS px, places=${map.buttons.length} → ${target} ads=${JSON.stringify(travelAds)} arrived ${dist.toFixed(1)} m away`);

check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
