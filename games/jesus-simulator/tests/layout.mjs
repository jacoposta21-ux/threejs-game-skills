/**
 * Readability and overlap check of the menu, HUD and overlays across many
 * screen sizes (desktop windows, phones and tablets in both orientations).
 * HUD states, each with the worst case for that state:
 *   on foot   — objective + how-to card, both prompts, 12 followers, a toast,
 *               a banner, the "click to look" hint, the waypoint at a screen edge
 *   riding    — riding panel with the lap timer, a toast, a banner
 *   talking   — a conversation with five answers
 * The game loop keeps running UI ticks but the simulation is frozen
 * (setPausedForScreenshot), so the HUD keeps this state while the viewport is resized.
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
const MIN_FONT = 13;

const QUICK = !!process.env.LAYOUT_QUICK;
const step = (m) => { if (process.env.LAYOUT_DEBUG) console.log(`  · ${m}`); };
const DESKTOP_ALL = [[1920, 1080], [1600, 900], [1366, 768], [1280, 720], [1280, 600], [1100, 620], [1024, 768], [1024, 600], [960, 540], [900, 500], [800, 600], [800, 450], [700, 400]];
const TOUCH_ALL = [[1060, 393], [932, 430], [844, 390], [667, 375], [568, 320], [430, 932], [390, 844], [375, 667], [1180, 820], [1024, 768], [768, 1024]];

/** Visible HUD groups; pairs must not intersect. Returns overlaps, off-screen groups and the smallest text. */
const measure = () => {
  const groups = {
    objective: '#hud-objective', rep: '#hud-rep', followers: '#hud-followers', ride: '#ride-hud', topright: '.hud-topright',
    coach: '#coach', prompt: '#prompt', ridePrompt: '#ride-prompt', label: '#miracle-label', hotbar: '#hotbar', toast: '#toasts .toast',
    banner: '#banner', lockHint: '#lock-hint', waypoint: '#waypoint', conversation: '#conversation',
    tTop: '.t-top', cast: '.t-cast', jump: '.t-jump', talk: '.t-talk', tRide: '.t-ride', follow: '.t-follow', ring: '.t-ring',
  };
  const vis = (el) => {
    if (!el || el.closest('[hidden]')) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.1) return false;
    }
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0;
  };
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
  const off = keys.filter((k) => r[k].x < -1 || r[k].y < -1 || r[k].x + r[k].w > innerWidth + 1 || r[k].y + r[k].h > innerHeight + 1).map((k) => `${k}@${Math.round(r[k].x)},${Math.round(r[k].y)},${Math.round(r[k].w)}x${Math.round(r[k].h)}`);
  let min = { size: 99, text: '' };
  for (const el of document.querySelectorAll('#hud *')) {
    if (!vis(el)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < min.size) min = { size, text: `${el.className || el.id}: ${el.textContent.trim().slice(0, 24)}` };
  }
  return { overlaps, off, min, shown: keys, body: document.body.className, vw: innerWidth, vh: innerHeight, wp: document.querySelector('#waypoint').style.transform, safe: JSON.stringify(window.__JESUS_SIM__.session.ui.safe) };
};

/** A screen (menu, pause, sheet): its card fits, and nothing inside is smaller than the minimum (after zoom). */
const measureScreen = (sel) => {
  const el = document.querySelector(sel);
  const b = el.getBoundingClientRect();
  const zoom = parseFloat(getComputedStyle(el).zoom || '1') || 1;
  let min = { size: 99, text: '' };
  let outside = '';
  for (const e of el.querySelectorAll('*')) {
    const cs = getComputedStyle(e);
    const rb = e.getBoundingClientRect();
    if (cs.display === 'none' || !rb.width) continue;
    if (rb.right > innerWidth + 1 || rb.bottom > innerHeight + 1 || rb.left < -1 || rb.top < -1) outside ||= `${e.className || e.tagName}`;
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const size = parseFloat(cs.fontSize) * zoom;
    if (size < min.size) min = { size: Math.round(size * 10) / 10, text: `${e.className || e.tagName}: ${e.textContent.trim().slice(0, 24)}` };
  }
  return { fits: b.x >= -1 && b.y >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1 && !outside, outside, zoom, rect: [Math.round(b.x), Math.round(b.y), Math.round(b.right), Math.round(b.bottom), innerWidth, innerHeight], min };
};

// LAYOUT_ONLY="touch:568x320,667x375;desktop:800x450" runs just those sizes
const only = Object.fromEntries((process.env.LAYOUT_ONLY || '').split(';').filter(Boolean).map((g) => { const [k, v] = g.split(':'); return [k, v.split(',').map((x) => x.split('x').map(Number))]; }));
const DESKTOP = only.desktop || (process.env.LAYOUT_ONLY ? [] : QUICK ? [[1280, 720], [800, 450]] : DESKTOP_ALL);
const TOUCH = only.touch || (process.env.LAYOUT_ONLY ? [] : QUICK ? [[1060, 393], [390, 844]] : TOUCH_ALL);

async function run(touch) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  if (process.env.LAYOUT_DEBUG) { page.on('console', (m) => { if (m.text().startsWith('WP')) console.log(m.text()); }); await page.addInitScript(() => { window.__wpDebug = true; }); }
  await page.goto(url);
  await page.waitForSelector('#menu:not([hidden])');
  // measure the layout at rest: entrance animations would shift boxes for a moment
  await page.addStyleTag({ content: '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; }' });
  const mode = touch ? 'touch' : 'desktop';
  const sizes = touch ? TOUCH : DESKTOP;
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => window.__JESUS_SIM__.session.ui.fitMenu());
    await page.waitForTimeout(120);
    const m = await page.evaluate(measureScreen, '.menu-panel');
    check(`${mode} ${w}x${h} menu: every part on screen, text ≥ ${MIN_FONT}px`, m.fits && m.min.size >= MIN_FONT - 0.05, JSON.stringify({ zoom: m.zoom, outside: m.outside, min: m.min }));
    if (w * h < 300000) await page.screenshot({ path: `${out}/${mode}-${w}x${h}-menu.png` });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  step('play');
  if (touch) await page.tap('#btn-play'); else await page.click('#btn-play');
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
  step('playing');
  await page.evaluate(() => { const s = window.__JESUS_SIM__.session; s.romans.setActive(false); s.suppressLockPause = true; s.monitorPerformance = () => {}; s.applyQuality('low'); });
  const d0 = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__.frame);
  await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame > f + 3, d0);
  step('frames');
  await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true);
    const ui = s.ui;
    const touchUi = document.body.classList.contains('touch-ui');
    ui.setObjective('MISSION · ROMAN OUTPOST', 'The Centurion\'s Servant', 'You need <b>Healing Touch</b> for this, and you have not received it yet. Go to <b>The Synagogue</b> first · <b>145 m</b> north-east · +2 more', 'Gifts are revealed by discovering places. Follow the gold marker.');
    ui.showCoach('NEW GIFT · HOLY LEVITATION', touchUi ? 'Tap its icon in the hotbar, aim at a person or an object (hold to lift and steer), then tap the gold button.' : 'Press <kbd>6</kbd>, aim at a person or an object (hold to lift and steer), then click (or press <kbd>Q</kbd>).', 5);
    ui.setPrompt('Talk to Bartholomew the farmer');
    ui.setRidePrompt('Ride the Roman chariot (stolen)');
    ui.setFollowers(12);
    ui.setLockHint(!touchUi);
    ui.toast('A sign from above: Faith +10 and more words to make it long', 'layout', 0);
    for (const el of document.querySelectorAll('.t-ride, .t-follow')) el.hidden = false;
    window.__placeWaypoint = () => {
      const c = s.camera;
      c.updateMatrixWorld();
      // 40 m to the camera's left, on the ground plane (the camera's right axis is never degenerate)
      const dir = c.position.clone().setFromMatrixColumn(c.matrixWorld, 0);
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
      dir.normalize().multiplyScalar(-40);
      const tgt = c.position.clone().add(dir);
      ui.measureSafe();
      ui.updateWaypoint({ x: tgt.x, y: tgt.y, z: tgt.z }, c, innerWidth, innerHeight, s.playerState.position);
      if (window.__wpDebug) console.log('WP', innerWidth, innerHeight, document.querySelector('#waypoint').style.transform, document.querySelector('#waypoint').hidden);
    };
  });
  const bannerOn = () => page.evaluate(() => {
    const ui = window.__JESUS_SIM__.session.ui;
    ui.bannerQueue.length = 0;
    ui.banner('A GIFT IS REVEALED', 'Holy Levitation', 'Lift an object — or a very surprised soldier — into the air.');
  });
  await bannerOn();
  step('hud state set');
  const states = ['on foot', 'riding', 'talking'];
  for (const state of states) {
    if (state === 'riding') {
      await page.evaluate(() => {
        const ui = window.__JESUS_SIM__.session.ui;
        ui.hideCoach();
        ui.setPrompt(null);
        ui.setRidePrompt(null);
        ui.setLockHint(false);
        ui.updateWaypoint(null);
        ui.setRideHud({ name: 'Roman chariot', kindLabel: 'chariot', stolen: true, gait: 'Gallop', fill: 0.9, lap: { time: 23.4, best: 19.87 } });
        ui.toast('Stealing a Roman chariot! The legion noticed.', 'layout2', 0);
      });
      await bannerOn();
    }
    if (state === 'talking') {
      await page.evaluate(() => {
        const ui = window.__JESUS_SIM__.session.ui;
        ui.setRideHud(null);
        ui.bannerQueue.length = 0;
        document.querySelector('#banner').hidden = true;
        document.body.classList.remove('banner-on');
        ui.showConversation({ name: 'Bartholomew', role: 'Farmer', text: 'Have you seen my donkey? She saw a camel once and has been dreaming of the desert ever since. Last seen trotting south.', options: ['★ The Wandering Donkey', 'How is the harvest this year?', 'Anything happening at the farm?', 'Bless you and your animals.', 'Peace be with you.'] });
      });
    }
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(150);
      const m = await page.evaluate(([st, fn]) => {
        const ui = window.__JESUS_SIM__.session.ui;
        ui.measureSafe();
        const before = document.querySelector('#waypoint').style.transform;
        const safeAt = JSON.stringify(ui.safe);
        if (st === 'on foot') window.__placeWaypoint();
        const r = (0, eval)(`(${fn})`)(); // place and measure in one step: no frame in between
        r.trace = { before, safeAt, after: document.querySelector('#waypoint').style.transform, hidden: document.querySelector('#waypoint').hidden };
        return r;
      }, [state, measure.toString()]);
      await page.screenshot({ path: `${out}/${mode}-${w}x${h}-${state.replace(' ', '-')}.png` });
      check(`${mode} ${w}x${h} HUD (${state}): no overlaps, on screen, text ≥ ${MIN_FONT}px`, m.overlaps.length === 0 && m.off.length === 0 && m.min.size >= MIN_FONT,
        `overlaps=${JSON.stringify(m.overlaps)} off=${JSON.stringify(m.off)} min=${JSON.stringify(m.min)} shown=${m.shown.length}${m.off.length ? ` body=${m.body} ${m.vw}x${m.vh} wp=${m.wp} safe=${m.safe} trace=${JSON.stringify(m.trace)}` : ''}`);
    }
  }
  await page.evaluate(() => window.__JESUS_SIM__.session.ui.hideConversation());
  // overlays: pause menu
  await page.evaluate(async () => {
    await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(false);
    window.__JESUS_SIM__.session.pause();
  });
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(200);
    const p = await page.evaluate(measureScreen, '.pause-card');
    const tabs = await page.evaluate(() => [...document.querySelectorAll('.pause-nav .btn')].every((b) => { const r = b.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && r.height >= 32; }));
    check(`${mode} ${w}x${h} pause menu fits, tabs reachable, text ≥ ${MIN_FONT}px`, (p.fits || /pause-body|list|stat|disclaimer/.test(p.outside)) && tabs && p.min.size >= MIN_FONT, JSON.stringify(p));
    if (w * h < 400000) await page.screenshot({ path: `${out}/${mode}-${w}x${h}-pause.png` });
  }
  await ctx.close();
}

if (DESKTOP.length) await run(false);
if (TOUCH.length) await run(true);
check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
