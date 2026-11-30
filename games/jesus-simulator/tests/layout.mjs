/**
 * Readability and overlap check of the HUD, menus and overlays across screen
 * sizes, with a worst-case HUD: long objective + hint, how-to card, two
 * prompts, riding panel with lap timer, 12 followers, a toast.
 * The game loop is frozen (setPausedForScreenshot) so the HUD keeps this
 * state while the viewport is resized.
 * Usage: node tests/layout.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/layout';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];
const MIN_FONT = 12;

const DESKTOP = [[1920, 1080], [1366, 768], [1280, 720], [1024, 768], [960, 540], [800, 600], [800, 450]];
const TOUCH = [[844, 390], [667, 375], [390, 844], [375, 667], [1024, 768], [768, 1024]];

/** Visible HUD groups; pairs must not intersect. Returns overlaps, off-screen groups and the smallest text. */
const measure = () => {
  const groups = {
    objective: '#hud-objective', rep: '#hud-rep', followers: '#hud-followers', ride: '#ride-hud', topright: '.hud-topright',
    coach: '#coach', prompt: '#prompt', ridePrompt: '#ride-prompt', label: '#miracle-label', hotbar: '#hotbar', toast: '#toasts .toast',
    tTop: '.t-top', cast: '.t-cast', jump: '.t-jump', talk: '.t-talk', tRide: '.t-ride', follow: '.t-follow', ring: '.t-ring',
  };
  const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !el.closest('[hidden]'); };
  const r = {};
  const els = {};
  for (const [k, s] of Object.entries(groups)) {
    const el = document.querySelector(s);
    if (!vis(el)) continue;
    const b = el.getBoundingClientRect();
    r[k] = { x: b.x, y: b.y, w: b.width, h: b.height };
    els[k] = el;
  }
  const hit = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  const keys = Object.keys(r);
  const overlaps = [];
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const [a, b] = [els[keys[i]], els[keys[j]]];
      if (a.contains(b) || b.contains(a)) continue; // a card inside a card is not an overlap
      if (hit(r[keys[i]], r[keys[j]])) overlaps.push(`${keys[i]}×${keys[j]}`);
    }
  }
  const off = keys.filter((k) => r[k].x < -1 || r[k].y < -1 || r[k].x + r[k].w > innerWidth + 1 || r[k].y + r[k].h > innerHeight + 1);
  let min = { size: 99, text: '' };
  for (const el of document.querySelectorAll('#hud *')) {
    if (!vis(el)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < min.size) min = { size, text: `${el.className || el.id}: ${el.textContent.trim().slice(0, 24)}` };
  }
  return { overlaps, off, min };
};

/** A screen (menu, pause, map, sheet): its card fits, and nothing inside is smaller than the minimum. */
const measureScreen = (sel) => {
  const el = document.querySelector(sel);
  const b = el.getBoundingClientRect();
  let min = { size: 99, text: '' };
  for (const e of el.querySelectorAll('*')) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || !e.getBoundingClientRect().width) continue;
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const size = parseFloat(cs.fontSize);
    if (size < min.size) min = { size, text: `${e.className || e.tagName}: ${e.textContent.trim().slice(0, 24)}` };
  }
  return { fits: b.x >= -1 && b.y >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1, rect: [Math.round(b.x), Math.round(b.y), Math.round(b.right), Math.round(b.bottom), innerWidth, innerHeight], min };
};

async function run(touch) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  await page.goto(url);
  await page.waitForSelector('#menu:not([hidden])');
  // measure the layout at rest: entrance animations (pop-in, rise) would shift boxes for a moment
  await page.addStyleTag({ content: '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; }' });
  const mode = touch ? 'touch' : 'desktop';
  for (const [w, h] of touch ? TOUCH : DESKTOP) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const m = await page.evaluate(measureScreen, '.menu-panel');
    const buttons = await page.evaluate(() => ['#btn-play', '#btn-settings', '#btn-howto', '#btn-about'].every((s) => { const b = document.querySelector(s).getBoundingClientRect(); return b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1; }));
    check(`${mode} ${w}x${h} menu: every button on screen, text ≥ ${MIN_FONT}px`, buttons && m.min.size >= MIN_FONT, JSON.stringify(m.min));
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  if (touch) await page.tap('#btn-play'); else await page.click('#btn-play');
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
  await page.evaluate(() => {
    const s = window.__JESUS_SIM__.session;
    s.romans.setActive(false);
    s.suppressLockPause = true;
  });
  const d0 = (await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__.frame));
  await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame > f + 3, d0);
  await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true);
    const ui = s.ui;
    ui.setObjective('MISSION · ROMAN OUTPOST', 'The Centurion\'s Servant', 'You need <b>Healing Touch</b> for this, and you have not received it yet. Go to <b>The Synagogue</b> first · <b>145 m</b> north-east · +2 more', 'Gifts are revealed by discovering places. Follow the gold marker.');
    const touchUi = document.body.classList.contains('touch-ui');
    ui.showCoach('NEW GIFT · HOLY LEVITATION', touchUi ? 'Tap its icon in the hotbar, aim at a person or an object (hold to lift and steer), then tap the gold button.' : 'Press <kbd>6</kbd>, aim at a person or an object (hold to lift and steer), then click (or press <kbd>Q</kbd>).', 5);
    ui.setPrompt('Talk to Bartholomew the farmer');
    ui.setRidePrompt('Ride the Roman chariot (stolen)');
    ui.setFollowers(12);
    ui.toast('A sign from above: Faith +10 and more words to make it long', 'layout', 0);
    for (const el of document.querySelectorAll('.t-ride, .t-follow')) el.hidden = false;
  });
  // state A: on foot — objective + how-to card, both prompts, 12 followers, a toast
  // state B: riding — riding panel with the lap timer (prompts and the how-to card are not shown while riding)
  for (const state of ['on foot', 'riding']) {
    if (state === 'riding') {
      await page.evaluate(() => {
        const ui = window.__JESUS_SIM__.session.ui;
        ui.hideCoach();
        ui.setPrompt(null);
        ui.setRidePrompt(null);
        ui.setRideHud({ name: 'Roman chariot', kindLabel: 'chariot', stolen: true, gait: 'Gallop', fill: 0.9, lap: { time: 23.4, best: 19.87 } });
        ui.toast('Stealing a Roman chariot! The legion noticed.', 'layout2', 0);
      });
    }
    for (const [w, h] of touch ? TOUCH : DESKTOP) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(250);
      const m = await page.evaluate(measure);
      await page.screenshot({ path: `${out}/${mode}-${w}x${h}-${state.replace(' ', '-')}.png` });
      check(`${mode} ${w}x${h} HUD (${state}): no overlaps, on screen, text ≥ ${MIN_FONT}px`, m.overlaps.length === 0 && m.off.length === 0 && m.min.size >= MIN_FONT,
        `overlaps=${JSON.stringify(m.overlaps)} off=${JSON.stringify(m.off)} min=${JSON.stringify(m.min)}`);
    }
  }
  // overlays: pause (every tab label), map, how-to sheet
  await page.evaluate(async () => {
    await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(false);
    window.__JESUS_SIM__.session.pause();
  });
  for (const [w, h] of touch ? TOUCH : DESKTOP) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(450);
    const p = await page.evaluate(measureScreen, '.pause-card');
    const tabs = await page.evaluate(() => [...document.querySelectorAll('.pause-nav .btn')].every((b) => { const r = b.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && r.height >= 32; }));
    check(`${mode} ${w}x${h} pause menu fits, tabs reachable, text ≥ ${MIN_FONT}px`, p.fits && tabs && p.min.size >= MIN_FONT, JSON.stringify(p));
    if (w * h < 400000) await page.screenshot({ path: `${out}/${mode}-${w}x${h}-pause.png` });
  }
  await ctx.close();
}

await run(false);
await run(true);
check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
