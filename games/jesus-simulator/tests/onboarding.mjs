/**
 * Full Launch checks: new players land in the game (no menu), a guided first
 * mission (workshop → Divine Push → Mary → The Wedding Wine), how-to hints for
 * gifts, and "you still need this gift" guidance. Returning players get the menu.
 * Usage: node tests/onboarding.mjs [baseUrl] [outDir]   (baseUrl WITHOUT ?menu=1)
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:4188/').replace(/\?.*$/, '');
const out = process.argv[3] || 'artifacts/onboarding';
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
const diag = () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
const waitFrames = async (n) => { const s = (await diag()).frame; await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame >= f, s + n); };
const S = (fn, arg) => page.evaluate(fn, arg);
const objective = () => page.evaluate(() => ({
  kicker: document.querySelector('#obj-kicker').textContent,
  title: document.querySelector('#obj-title').textContent,
  detail: document.querySelector('#obj-detail').textContent,
  hint: document.querySelector('#obj-hint').hidden ? '' : document.querySelector('#obj-hint').textContent,
  waypoint: !document.querySelector('#waypoint').hidden,
}));
const press = async (key) => { await page.keyboard.press(key); await waitFrames(3); };

// ---- first load: straight into the game
await page.goto(base);
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing' || !document.querySelector('#menu').hidden);
await waitFrames(4);
let d = await diag();
const menuHidden = await page.evaluate(() => document.querySelector('#menu').hidden);
await S(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(false); s.suppressLockPause = true; });
let o = await objective();
await page.screenshot({ path: `${out}/01-first-load.png` });
check('First load lands directly in gameplay (no menu), with a guided first step and a marker', d.screen === 'playing' && menuHidden && /GETTING STARTED/.test(o.kicker) && /workshop/i.test(o.title) && /WASD/.test(o.hint) && o.waypoint,
  `${d.screen} menuHidden=${menuHidden} ${JSON.stringify(o)}`);

// ---- step 1 → 2: reach the workshop: Divine Push is revealed, with a how-to card
await S(() => { const s = window.__JESUS_SIM__.session; s.player.teleport(-30, 0, 15, 2.0); s.simulate(0.2); });
await waitFrames(4);
o = await objective();
const coach = await page.evaluate(() => ({ shown: !document.querySelector('#coach').hidden, text: document.querySelector('#coach-text').textContent, pulse: !!document.querySelector('.slot.pulse') }));
await page.screenshot({ path: `${out}/02-gift-revealed.png` });
check('At the workshop: Divine Push revealed, objective explains how to use it, a how-to card shows and the slot pulses',
  /2\/3/.test(o.kicker) && /Press 1/.test(o.hint) && coach.shown && /Press 1/.test(coach.text) && coach.pulse, `${JSON.stringify(o)} coach=${JSON.stringify(coach)}`);

// ---- step 2 → 3: use it (real key)
await press('KeyQ');
await waitFrames(3);
o = await objective();
const coachAfter = await page.evaluate(() => document.querySelector('#coach').hidden);
check('Using Divine Push completes the step and hides the how-to card; next: talk to Mary', /3\/3/.test(o.kicker) && /Mary/.test(o.title) && /E/.test(o.hint) && coachAfter && o.waypoint, JSON.stringify(o));

// ---- step 3: talk to Mary (E) and accept The Wedding Wine (number keys)
await S(() => {
  const s = window.__JESUS_SIM__.session;
  const m = s.npcs.byId.get('npc.mary');
  const yaw = 0;
  s.player.teleport(m.pos.x - Math.sin(yaw) * 1.5, 0, m.pos.z - Math.cos(yaw) * 1.5, yaw);
  s.playerState.yaw = yaw;
});
await waitFrames(3);
await press('KeyE');
const opts = await page.evaluate(() => [...document.querySelectorAll('.conv-opt span')].map((x) => x.textContent));
const wi = opts.findIndex((x) => /Wedding/.test(x));
if (wi >= 0) await press(`Digit${wi + 1}`);
await waitFrames(2);
const opts2 = await page.evaluate(() => [...document.querySelectorAll('.conv-opt span')].map((x) => x.textContent));
const ai = opts2.findIndex((x) => /see what I can do/.test(x));
if (ai >= 0) await press(`Digit${ai + 1}`);
await waitFrames(3);
for (let i = 0; i < 4 && (await S(() => window.__JESUS_SIM__.session.dialogue.active)); i += 1) await press('Escape');
await waitFrames(3);
o = await objective();
await page.screenshot({ path: `${out}/03-needs-gift.png` });
const tut = await S(() => window.__JESUS_SIM__.session.flags.tut);
check('Accepting The Wedding Wine ends the tutorial; the mission says Water to Wine is missing and leads to The Town Well',
  wi >= 0 && ai >= 0 && !tut && /Wedding Wine/.test(o.title) && /Water to Wine/.test(o.detail) && /Town Well/.test(o.detail) && o.waypoint,
  `options=${JSON.stringify(opts)} → ${JSON.stringify(opts2)} tut=${tut} ${JSON.stringify(o)}`);
const dot = await S(() => { const s = window.__JESUS_SIM__.session; return s.missionDots().find((x) => x.tracked); });
check('The map marker of the mission points to The Town Well too (not to a spot where nothing can be done yet)', dot && Math.hypot(dot.x, dot.z) < 1, JSON.stringify(dot));

// ---- receive the gift at the well → the mission resumes; at the jars it explains how to use it
await S(() => { const s = window.__JESUS_SIM__.session; s.player.teleport(2.5, 0, 2.5, 0); s.simulate(0.2); });
await waitFrames(4);
o = await objective();
check('After the well reveals Water to Wine, the mission resumes with its real step', /wedding feast/i.test(o.detail) && !/not received/.test(o.detail), JSON.stringify(o));
await S(() => { const s = window.__JESUS_SIM__.session; s.player.teleport(15.5, 0, 9.5, 0); s.simulate(0.2); });
await waitFrames(4);
o = await objective();
await page.screenshot({ path: `${out}/04-how-to-use.png` });
check('At the feast the objective explains how to use Water to Wine', /jars/.test(o.detail) && /Press 3/.test(o.hint), JSON.stringify(o));

// ---- a mission accepted without its gift warns at once (Fishers of Men needs Walk on Water)
await S(() => { window.__toasts = []; const s = window.__JESUS_SIM__.session; const t = s.ui.toast.bind(s.ui); s.ui.toast = (txt, ...r) => { window.__toasts.push(txt); return t(txt, ...r); }; s.missions.accept('mission.fishers'); });
await waitFrames(2);
const toasts = await S(() => window.__toasts);
check('Accepting a mission whose gift is still locked says where to get it', toasts.some((x) => /Walk on Water/.test(x) && /Shore of Galilee/.test(x)), JSON.stringify(toasts));

// ---- returning player: the menu (Continue)
await S(() => window.__JESUS_SIM__.session.saveGame());
await page.reload();
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'menu' || window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
await waitFrames(3);
d = await diag();
const label = await page.evaluate(() => document.querySelector('#btn-play').textContent);
check('Returning players start at the menu with Continue', d.screen === 'menu' && /CONTINUE/.test(label), `${d.screen} "${label}"`);

check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
