/**
 * The back of Jesus' head must stay covered by hair in every pose: walking,
 * sprinting, jumping and landing. The head/hand skin is swapped for an unlit
 * magenta marker; a close camera behind the head renders each fixed-step frame
 * and counts marker pixels inside the head's on-screen box (the hands are
 * outside it). Also writes a contact sheet with the normal skin.
 * Usage: node tests/hair-check.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/hair';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 360 } });
page.setDefaultTimeout(180000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');

await page.evaluate(() => {
  const S = window.__JESUS_SIM__.session;
  S.loop.stop();
  S.monitorPerformance = () => {};
  S.romans.setActive(false);
  S.suppressLockPause = true;
  document.querySelector('#hud').style.visibility = 'hidden';
  S.player.teleport(-6, 0, 20, Math.PI); // open ground, walking towards -z
  S.cam.yaw = 0;
  const idle = { moveX: 0, moveY: 0, sprint: false, jump: false, jumpHeld: false, interact: false, vehicle: false, map: false, primary: false, cast: false, castHeld: false, aim: false, slot: null, lookX: 0, lookY: 0, zoom: 0, command: false };
  let intent = { ...idle };
  S.input.read = () => ({ ...intent });
  let t = 50;
  // skin → unlit magenta marker (toggled per capture)
  const skins = [];
  S.model.group.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.color?.getHexString() === 'e0b48a' && !skins.includes(m)) skins.push(m); });
  const keep = skins.map((m) => ({ m, color: m.color.clone(), emissive: m.emissive?.clone() }));
  window.__marker = (on) => keep.forEach(({ m, color, emissive }) => {
    if (on) { m.color.set('#ff00ff'); m.emissive?.set('#ff00ff'); } else { m.color.copy(color); if (emissive) m.emissive.copy(emissive); }
  });
  window.__skins = skins.length;
  const v = S.camera.position.clone();
  window.__step = (want) => {
    intent = { ...idle, ...want };
    for (let k = 0; k < 2; k += 1) {
      S.pausedForScreenshot = false;
      S.intent = { ...intent };
      S.fixedUpdate(1 / 60);
      t += 1 / 60;
      S.update(1 / 60, 1, t);
      intent = { ...intent, jump: false };
    }
    S.pausedForScreenshot = true;
    // camera 1.3 m behind and a little above the head, looking at it
    S.model.group.updateMatrixWorld(true);
    const head = S.model.head.getWorldPosition(v.clone());
    head.y += 0.3;
    const yaw = S.playerState.yaw; // facing direction
    S.camera.position.set(head.x - Math.sin(yaw) * 1.3, head.y + 0.25, head.z - Math.cos(yaw) * 1.3);
    S.camera.lookAt(head);
    S.render();
    // the head's screen box (half-size ~0.42 m around the head centre)
    const p = head.clone().project(S.camera);
    const c = S.renderer.domElement;
    return { x: (p.x * 0.5 + 0.5) * c.clientWidth, y: (-p.y * 0.5 + 0.5) * c.clientHeight };
  };
});

const shots = [];
const plan = [
  ...Array(10).fill({ moveY: 1 }), // walk
  ...Array(10).fill({ moveY: 1, sprint: true }), // sprint
  { moveY: 1, sprint: true, jump: true, jumpHeld: true }, ...Array(14).fill({ moveY: 1, sprint: true, jumpHeld: true }), // jump + land
  ...Array(6).fill({}), // stop
];
let worst = { px: 0, i: -1 };
for (let i = 0; i < plan.length; i += 1) {
  const c = await page.evaluate((w) => window.__step(w), plan[i]);
  // marker frame: count magenta in a 120x120 box around the head
  await page.evaluate(() => { window.__marker(true); window.__JESUS_SIM__.session.render(); });
  const box = { x: Math.max(0, Math.round(c.x - 60)), y: Math.max(0, Math.round(c.y - 60)), width: 120, height: 120 };
  const png = await page.screenshot({ clip: box, timeout: 180000 });
  const px = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] > 180 && d[k + 1] < 90 && d[k + 2] > 180) n += 1;
    return n;
  }, png.toString('base64'));
  if (px > worst.px) worst = { px, i };
  await page.evaluate(() => { window.__marker(false); window.__JESUS_SIM__.session.render(); });
  if (i % 3 === 0) shots.push((await page.screenshot({ clip: box, timeout: 180000 })).toString('base64'));
}
const skins = await page.evaluate(() => window.__skins);
// contact sheet
const sheet = await browser.newPage({ viewport: { width: 840, height: 300 } });
await sheet.setContent(`<body style="margin:0;background:#222;display:flex;flex-wrap:wrap;gap:4px">${shots.map((s) => `<img width="116" src="data:image/png;base64,${s}">`).join('')}</body>`);
await sheet.screenshot({ path: `${out}/hair-sheet.png`, fullPage: true });
await browser.close();
const ok = skins > 0 && worst.px <= 4 && errors.length === 0;
const result = { ok, skinMaterials: skins, frames: plan.length, worstSkinPixels: worst.px, worstFrame: worst.i, errors };
fs.writeFileSync(`${out}/results.json`, JSON.stringify(result, null, 2));
console.log(`${ok ? 'PASS' : 'FAIL'} Back of the head stays covered by hair (walk, sprint, jump, land): worst ${worst.px} skin px in frame ${worst.i} of ${plan.length}, skin materials=${skins}`);
process.exit(ok ? 0 : 1);
