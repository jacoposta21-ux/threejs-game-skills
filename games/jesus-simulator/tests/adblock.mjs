/**
 * Ads under AdBlock and the new natural break:
 *  1. The SDK loads but every ad errors (what an ad blocker does): midgame and
 *     rewarded requests fail and the game simply carries on (playing, unmuted).
 *  2. The SDK script itself is blocked (?crazygames=1, request aborted): the
 *     game falls back to the local platform and plays normally.
 *  3. A midgame ad is requested a few seconds after a mission is completed
 *     (with the SDK double that plays ads), once the conversation is over.
 * Usage: node tests/adblock.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/adblock';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];

const DOUBLE = (mode) => {
  const calls = [];
  window.__sdkCalls = calls;
  window.__PLATFORM_SDK__ = {
    environment: 'crazygames',
    init: async () => { calls.push('init'); },
    game: { settings: { muteAudio: false }, loadingStart() {}, loadingStop() {}, gameplayStart: () => calls.push('gameplayStart'), gameplayStop: () => calls.push('gameplayStop'), happytime: () => calls.push('happytime'), addSettingsChangeListener() {} },
    ad: {
      requestAd: (type, cb) => {
        calls.push(`requestAd:${type}`);
        if (mode === 'blocked') setTimeout(() => cb.adError?.({ code: 'adblocker', message: 'Ad blocked' }), 30);
        else {
          setTimeout(() => { cb.adStarted?.(); calls.push('adStarted'); }, 30);
          setTimeout(() => { cb.adFinished?.(); calls.push('adFinished'); }, 1500);
        }
      },
    },
    data: { getItem: () => null, setItem() {}, removeItem() {} },
  };
};

async function open(init, mode, targetUrl = url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  page.on('console', (m) => { if (m.type() === 'error' && !/sdk\.crazygames|ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  if (init) await page.addInitScript(init, mode);
  return { ctx, page, go: () => page.goto(targetUrl) };
}
const waitFrames = async (page, n) => { const s = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__.frame); await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame >= f, s + n); };
const play = async (page) => {
  await page.waitForSelector('#menu:not([hidden])');
  await page.click('#btn-play');
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
  await page.evaluate(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(false); s.suppressLockPause = true; });
  await waitFrames(page, 3);
};

// ---- 1. ads blocked
let { ctx, page, go } = await open(DOUBLE, 'blocked');
await go();
await play(page);
const mid = await page.evaluate(async () => { const s = window.__JESUS_SIM__.session; s.playSinceAd = 400; return s.maybeMidgame('test'); });
await waitFrames(page, 3);
let d = await page.evaluate(() => ({ screen: window.__THREE_GAME_DIAGNOSTICS__.screen, muted: window.__JESUS_SIM__.session.audio.platformMuted, faith: window.__JESUS_SIM__.session.playerState.faith }));
const rew = await page.evaluate(async () => window.__JESUS_SIM__.session.rewardedFaith());
await waitFrames(page, 3);
const after = await page.evaluate(() => ({ screen: window.__THREE_GAME_DIAGNOSTICS__.screen, faith: window.__JESUS_SIM__.session.playerState.faith, gameplay: window.__JESUS_SIM__.session.platform.gameplay }));
check('AdBlock: failed midgame and rewarded ads leave the game playing, unmuted, with no reward', /^(skipped|error)/.test(mid) && /^(skipped|error|unavailable)/.test(rew) && d.screen === 'playing' && !d.muted && after.screen === 'playing' && after.faith === d.faith && after.gameplay,
  `midgame=${mid} rewarded=${rew} during=${JSON.stringify(d)} after=${JSON.stringify(after)}`);
await ctx.close();

// ---- 2. the SDK script is blocked
({ ctx, page, go } = await open(null, null, `${url}&crazygames=1`));
await page.route(/sdk\.crazygames\.com/, (r) => r.abort());
await go();
await play(page);
d = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
const before = await page.evaluate(() => ({ ...window.__JESUS_SIM__.session.playerState.position }));
await page.evaluate(() => window.__JESUS_SIM__.session.player.teleport(-9, 0, 4, 0));
await page.keyboard.down('KeyW');
await page.evaluate(() => window.__JESUS_SIM__.session.simulate(1));
await page.keyboard.up('KeyW');
const moved = await page.evaluate(() => window.__JESUS_SIM__.session.playerState.position.distanceTo({ x: -9, y: window.__JESUS_SIM__.session.playerState.position.y, z: 4 }));
check('SDK script blocked: the game falls back to the local platform (no ads) and plays', d.platform.name === 'local' && d.screen === 'playing' && moved > 1, `platform=${d.platform.name} moved=${moved.toFixed(2)} (from ${JSON.stringify(before)})`);
await ctx.close();

// ---- 3. a midgame ad a few seconds after a mission is completed
({ ctx, page, go } = await open(DOUBLE, 'plays'));
await go();
await play(page);
await page.evaluate(() => {
  const s = window.__JESUS_SIM__.session;
  s.playSinceAd = 400;
  s.missions.accept('mission.wedding');
  s.missions.advance('mission.wedding');
  s.missions.advance('mission.wedding');
  s.missions.advance('mission.wedding');
});
await page.waitForFunction(() => window.__sdkCalls.includes('requestAd:midgame'), null, { timeout: 120000 }).catch(() => {});
const calls = await page.evaluate(() => window.__sdkCalls.slice());
await page.waitForFunction(() => window.__sdkCalls.includes('adFinished'), null, { timeout: 60000 }).catch(() => {});
await waitFrames(page, 4);
// the break card waits for the player: E / Space continues the journey
const atBreak = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__.screen);
await page.keyboard.press('KeyE');
await waitFrames(page, 4);
d = await page.evaluate(() => ({ screen: window.__THREE_GAME_DIAGNOSTICS__.screen, muted: window.__JESUS_SIM__.session.audio.platformMuted }));
check('Mission complete → midgame ad at the break; E continues play afterwards', calls.indexOf('happytime') > -1 && calls.indexOf('requestAd:midgame') > calls.indexOf('happytime') && atBreak === 'break' && d.screen === 'playing' && !d.muted,
  `calls=${JSON.stringify(calls.slice(-8))} atBreak=${atBreak} after=${JSON.stringify(d)}`);
await ctx.close();

check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
