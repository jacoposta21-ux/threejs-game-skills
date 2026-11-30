/**
 * The REAL CrazyGames HTML5 SDK v3 (loaded by index.html from sdk.crazygames.com)
 * in its 'local' environment on 127.0.0.1 with ?crazygames=1: init, events,
 * data module saves, settings listener, and its demo midgame / rewarded ads.
 * Without the flag the game must use the local no-op platform.
 * Needs network access to sdk.crazygames.com.
 * Usage: node tests/sdk-real.mjs [baseUrl] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:4188/').replace(/\?.*$/, '');
const out = process.argv[3] || 'artifacts/sdk-real';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(180000);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const S = (fn) => page.evaluate(fn);

await page.goto(`${base}?menu=1&crazygames=1`);
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'menu');
let r = await S(() => ({ version: !!window.CrazyGames?.SDK, env: window.CrazyGames.SDK.environment, platform: window.__JESUS_SIM__.session.platform.stats() }));
check('Real SDK: initialised during loading, environment local, loadingStart → loadingStop', r.env === 'local' && r.platform.name === 'crazygames' && r.platform.log.join() === 'loadingStart,loadingStop', JSON.stringify(r.platform.log));

await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
await S(() => { const s = window.__JESUS_SIM__.session; s.suppressLockPause = true; s.romans.setActive(false); s.saveGame(); });
r = await S(() => ({ log: window.__JESUS_SIM__.session.platform.stats().log }));
const stored = await S(() => { const d = window.CrazyGames.SDK.data; const out = {}; for (const k of ['jesus-simulator.save.v1', 'jesus-simulator.settings.v1']) out[k] = !!d.getItem(k); return out; });
check('Real SDK: gameplayStart on play; the save goes to the SDK data module', r.log.includes('gameplayStart') && stored['jesus-simulator.save.v1'], JSON.stringify({ log: r.log, stored }));

await S(() => { const s = window.__JESUS_SIM__.session; s.playSinceAd = 400; window.__mid = s.maybeMidgame('test'); });
await page.waitForFunction(() => window.__JESUS_SIM__.session.screen === 'ad', null, { timeout: 30000 }).catch(() => {});
const during = await S(() => ({ screen: window.__JESUS_SIM__.session.screen, muted: window.__JESUS_SIM__.session.audio.platformMuted, gameplay: window.__JESUS_SIM__.session.platform.gameplay }));
await page.screenshot({ path: `${out}/midgame-demo-ad.png`, timeout: 180000 });
const mid = await S(() => window.__mid);
const f0 = await S(() => window.__JESUS_SIM__.session.playerState.faith);
const rew = await S(() => window.__JESUS_SIM__.session.rewardedFaith());
const after = await S(() => ({ screen: window.__JESUS_SIM__.session.screen, muted: window.__JESUS_SIM__.session.audio.platformMuted, faith: window.__JESUS_SIM__.session.playerState.faith, gameplay: window.__JESUS_SIM__.session.platform.gameplay }));
check('Real SDK demo ads: midgame pauses + mutes the game and resumes it; rewarded grants Faith +10', during.screen === 'ad' && during.muted && !during.gameplay && mid === 'shown' && rew === 'shown' && after.screen === 'playing' && !after.muted && after.gameplay && after.faith === f0 + 10,
  JSON.stringify({ during, mid, rew, after }));

await page.goto(`${base}?menu=1`);
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'menu');
r = await S(() => ({ name: window.__JESUS_SIM__.session.platform.name, sdkEnv: window.CrazyGames?.SDK?.environment, ads: window.__JESUS_SIM__.session.platform.supportsAds }));
check('Without the flag on 127.0.0.1 the game uses the local no-op platform (no ads)', r.name === 'local' && !r.ads, JSON.stringify(r));

check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((x) => !x.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
