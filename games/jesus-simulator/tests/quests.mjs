/**
 * Quest awareness (CrazyGames follow-up): with no mission under way the objective card, the gold
 * marker and the minimap lead to the nearest person offering a mission, and every "Mission complete"
 * card names who needs help next. Exploring stays a side line; with no missions left the card goes
 * back to exploring.
 * Usage: node tests/quests.mjs [baseUrl] [outDir]   (baseUrl WITHOUT ?menu=1)
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:4188/').replace(/\?.*$/, '');
const out = process.argv[3] || 'artifacts/quests';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];

async function session(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  await page.goto(base);
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
  await page.evaluate(() => {
    const s = window.__JESUS_SIM__.session;
    s.romans.setActive(false);
    window.__frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  });
  return { ctx, page };
}
const objective = (page) => page.evaluate(() => ({
  kicker: document.querySelector('#obj-kicker').textContent,
  title: document.querySelector('#obj-title').textContent,
  detail: document.querySelector('#obj-detail').textContent,
  hint: document.querySelector('#obj-hint').hidden ? '' : document.querySelector('#obj-hint').textContent,
  waypoint: !document.querySelector('#waypoint').hidden,
}));

// ---- a new player finishes the tutorial mission (The Wedding Wine): what comes next?
{
  const { ctx, page } = await session({ width: 1280, height: 720 });
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.flags.tut = 0;
    s.missions.accept('mission.wedding');
    await window.__frames(4);
    const def = s.missions.byId.get('mission.wedding');
    for (let i = 0; i < def.steps.length; i += 1) s.missions.advance('mission.wedding');
    await window.__frames(6);
    const card = document.querySelector('#break-card')?.textContent || '';
    const screen = s.screen;
    s.closeBreak?.();
    await window.__frames(6);
    const q = s.nextQuest();
    return { card, screen, quest: q ? { id: q.def.id, giver: q.giver.name, waiting: q.waiting } : null, guide: !!s.guideTarget, dots: s.missionDots().filter((d) => d.kind === 'giver' && d.tracked).length };
  });
  const o = await objective(page);
  await page.screenshot({ path: `${out}/after-wedding-objective.png` });
  check('Mission complete card names who needs help next', r.screen === 'break' && /Next:/.test(r.card) && r.quest && r.card.includes(r.quest.giver) && /gold !/.test(r.card), JSON.stringify({ card: r.card.slice(0, 240), quest: r.quest }));
  check('With no mission under way, the objective leads to the nearest quest giver (marker, minimap glow, how to accept)',
    /^NEW MISSION/.test(o.kicker) && o.title === `${r.quest.giver} needs your help` && /gold !/.test(o.detail) && /Exploring: Nazareth/.test(o.detail) && /★/.test(o.hint) && o.waypoint && r.guide && r.dots === 1,
    JSON.stringify({ o, r }));

  // walking up to the giver and accepting: the card switches to that mission
  const acc = await page.evaluate(async (id) => {
    const s = window.__JESUS_SIM__.session;
    s.missions.accept(id);
    await window.__frames(6);
    return { tracked: s.missions.tracked, title: document.querySelector('#obj-title').textContent };
  }, r.quest.id);
  check('Accepting the suggested mission tracks it on the objective card', acc.tracked === r.quest.id && /MISSION ·/.test((await objective(page)).kicker) && !/needs your help/.test(acc.title), JSON.stringify(acc));

  // every mission done: back to exploring
  const fin = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    for (const m of s.missions.defs) s.missions.state[m.id] = { status: 'done', step: 0, progress: 0 };
    s.missions.tracked = null;
    s.updateObjective();
    await window.__frames(4);
    return { quest: s.nextQuest(), title: document.querySelector('#obj-title').textContent };
  });
  check('With no missions left, the objective goes back to exploring', !fin.quest && /Discover Nazareth|Explore Galilee|Galilee Explored/.test(fin.title), JSON.stringify(fin));
  await ctx.close();
}

// ---- prefers a mission the player can do now; never a centurion while the legion hunts you
{
  const { ctx, page } = await session({ width: 1280, height: 720 });
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.flags.tut = 0;
    const gaius = s.romans.byId.get('roman.gaius');
    const g = gaius.render || gaius.pos;
    s.player.teleport(g.x + 3, window.__JESUS_SIM__.terrainHeight(g.x + 3, g.z) + 0.2, g.z, 0);
    s.simulate(0.1);
    await window.__frames(4);
    for (const m of s.missions.defs) if (m.id !== 'mission.centurion' && m.id !== 'mission.fishers') s.missions.state[m.id] = { status: 'done', step: 0, progress: 0 };
    s.missions.tracked = null;
    // standing next to Gaius: his mission is the nearest; while wanted he offers nothing, so Fishers is next
    const calm = s.nextQuest()?.def.id;
    const heat = s.romans.attention.heat;
    s.romans.attention.heat = 1.5;
    const wanted = s.nextQuest()?.def.id;
    s.romans.attention.heat = heat;
    return { calm, wanted, wow: s.miracles.isUnlocked('miracle.walk-on-water') };
  });
  check('The suggestion picks the nearest giver, and skips the centurion while wanted', r.calm === 'mission.centurion' && r.wanted === 'mission.fishers', JSON.stringify(r));
  await ctx.close();
}

// ---- phone: the card still fits and shows the suggestion
{
  const { ctx, page } = await session({ width: 844, height: 390 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.flags.tut = 0;
    s.missions.state['mission.wedding'] = { status: 'done', step: 0, progress: 0 };
    s.missions.tracked = null;
    await window.__frames(8);
  });
  // the "Chapter I · Nazareth" welcome banner covers the card for its first seconds
  await page.waitForFunction(() => { const r = document.querySelector('#hud-objective').getBoundingClientRect(); return r.width > 0 && getComputedStyle(document.querySelector('#hud-objective')).opacity > 0.9 && !document.querySelector('.banner:not([hidden])'); }, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(500);
  const o = await objective(page);
  const box = await page.evaluate(() => { const el = document.querySelector('#hud-objective'); const r = el.getBoundingClientRect(); return { right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight, visible: r.width > 0 && !el.hidden && getComputedStyle(el).visibility !== 'hidden' && +getComputedStyle(el).opacity > 0.5 }; });
  await page.screenshot({ path: `${out}/phone-objective.png` });
  check('Phone landscape: the quest suggestion shows, with touch wording, inside the screen', /^NEW MISSION/.test(o.kicker) && /tap/i.test(o.hint) && box.visible && box.right <= box.w && box.bottom <= box.h, JSON.stringify({ o, box }));
  await ctx.close();
}

check('No console or page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ base, results, errors }, null, 2));
const passed = results.filter((x) => x.ok).length;
console.log(`${passed}/${results.length} passed`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
