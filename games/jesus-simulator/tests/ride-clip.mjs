/**
 * The rider must sit ON the animal, not in it. For every ride that is
 * straddled (donkeys, horses, the camel), Yeshua is mounted, stands still and
 * gallops; every vertex of his model is tested against the animal's torso
 * (a rounded box, the same shape the body mesh is built from). Vertices more
 * than 3 cm inside it count as clipping. Writes side/back/low views as a sheet.
 * Usage: node tests/ride-clip.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/ride-clip';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 360, height: 270 } });
page.setDefaultTimeout(180000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');

const rides = await page.evaluate(() => {
  const S = window.__JESUS_SIM__.session;
  S.loop.stop();
  S.monitorPerformance = () => {};
  S.romans.setActive(false);
  S.suppressLockPause = true;
  document.querySelector('#hud').style.visibility = 'hidden';
  const idle = { moveX: 0, moveY: 0, sprint: false, jump: false, jumpHeld: false, interact: false, vehicle: false, map: false, primary: false, cast: false, castHeld: false, aim: false, slot: null, lookX: 0, lookY: 0, zoom: 0, command: false };
  S.input.read = () => ({ ...idle, moveY: window.__mv || 0, sprint: !!window.__sp });
  let t = 100;
  window.__step = (n) => {
    for (let k = 0; k < n; k += 1) { S.pausedForScreenshot = false; S.fixedUpdate(1 / 60); t += 1 / 60; S.update(1 / 60, 1, t); }
    S.pausedForScreenshot = true;
  };
  /** Vertices of the Jesus model inside the ridden animal's torso (rounded box), deeper than `margin`. */
  window.__clip = (margin = 0.03) => {
    const v = S.vehicles.ridden;
    const q = v.model.animals[0];
    const sp = q.species;
    const [w, h, l] = sp.torso;
    const half = [w / 2, h / 2, l / 2];
    const r = 0.18;
    S.scene.updateMatrixWorld(true); // the animal's parents too (a far-away ride may not have been rendered yet)
    const inv = q.root.matrixWorld.clone().invert();
    const p = S.camera.position.clone();
    let count = 0;
    let deepest = 0;
    const parts = new Set();
    S.model.group.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        const qx = Math.abs(p.x) - (half[0] - r);
        const qy = Math.abs(p.y - sp.torsoY) - (half[1] - r);
        const qz = Math.abs(p.z) - (half[2] - r);
        const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
        if (d < -margin) {
          count += 1;
          deepest = Math.max(deepest, -d);
          parts.add(o.material?.color ? `#${o.material.color.getHexString()}` : o.name);
        }
      }
    });
    return { count, deepest: Math.round(deepest * 100) / 100, parts: [...parts] };
  };
  window.__view = (ang, dist, h, look) => {
    const v = S.vehicles.ridden;
    const g = S.model.group.position;
    const yaw = v.renderYaw + ang;
    S.camera.position.set(g.x + Math.sin(yaw) * dist, g.y + h, g.z + Math.cos(yaw) * dist);
    S.camera.lookAt(g.x, g.y + look, g.z);
    S.render();
  };
  // straddled rides: one animal, not a cart bench, not a chariot; one of each species
  const seen = new Set();
  return S.vehicles.list.filter((v) => v.model.animals.length === 1 && !v.model.wheels?.length && !v.model.standing && !seen.has(v.model.animals[0].species) && seen.add(v.model.animals[0].species)).map((v) => v.id);
});

const results = [];
const shots = [];
for (const id of rides) {
  const mounted = await page.evaluate((vid) => {
    const S = window.__JESUS_SIM__.session;
    if (S.vehicles.ridden) S.vehicles.dismount(S.player, S.playerState, { force: true });
    S.mountForTest(vid);
    window.__mv = 0; window.__sp = 0;
    window.__step(20);
    return S.vehicles.ridden?.id;
  }, id);
  let worst = { count: 0, deepest: 0, parts: [] };
  for (const [mv, sp] of [[0, 0], [1, 0], [1, 1]]) {
    await page.evaluate(([m, s]) => { window.__mv = m; window.__sp = s; }, [mv, sp]);
    for (let i = 0; i < 12; i += 1) {
      const c = await page.evaluate(() => { window.__step(3); return window.__clip(); });
      if (c.count > worst.count) worst = c;
    }
  }
  await page.evaluate(() => { window.__mv = 0; window.__sp = 0; window.__step(30); });
  for (const [ang, dist, hh, look] of [[Math.PI / 2, 2.8, 0.9, 0.5], [Math.PI, 3.0, 1.0, 0.6], [-Math.PI / 2 + 0.4, 2.4, -0.3, 0.4]]) {
    await page.evaluate(([a, d, h, l]) => window.__view(a, d, h, l), [ang, dist, hh, look]);
    shots.push({ id, b64: (await page.screenshot({ timeout: 180000 })).toString('base64') });
  }
  if (mounted !== id) worst = { count: 9999, deepest: 0, parts: [`not mounted (${mounted})`] };
  results.push({ id, ...worst });
  console.log(`${worst.count === 0 ? 'PASS' : 'FAIL'} ${id}: ${worst.count} rider vertices inside the animal (deepest ${worst.deepest} m) ${JSON.stringify(worst.parts)}`);
}
const sheet = await browser.newPage({ viewport: { width: 1092, height: 300 } });
await sheet.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(3,360px);gap:6px">${shots.map((s) => `<img src="data:image/png;base64,${s.b64}">`).join('')}</body>`);
await sheet.screenshot({ path: `${out}/ride-clip-sheet.png`, fullPage: true });
await browser.close();
const failed = results.filter((r) => r.count > 0).length + (errors.length ? 1 : 0);
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, errors }, null, 2));
console.log(`${results.length - results.filter((r) => r.count > 0).length}/${results.length} rides clean${errors.length ? ` · errors: ${errors[0]}` : ''}`);
process.exit(failed ? 1 : 0);
