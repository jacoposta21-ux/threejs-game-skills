/**
 * Store covers rendered from the game itself: an in-game shot with the HUD hidden and only the
 * game title on top (no taglines, buttons or other text).
 * Sizes: landscape 1920x1080, portrait 800x1200, square 800x800.
 *
 * Usage: node scripts/covers.mjs [url] [outDir]
 * (the preview server must be running: npx vite preview --host 127.0.0.1 --port 4188)
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const outDir = process.argv[3] || 'artifacts/store';
fs.mkdirSync(outDir, { recursive: true });

const COVERS = [
  { name: 'cover-landscape-1920x1080', width: 1920, height: 1080 },
  { name: 'cover-portrait-800x1200', width: 800, height: 1200 },
  { name: 'cover-square-800x800', width: 800, height: 800 },
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const only = process.env.COVERS ? process.env.COVERS.split(',') : null;
for (const c of COVERS.filter((x) => !only || only.some((o) => x.name.includes(o)))) {
  const page = await browser.newPage({ viewport: { width: c.width, height: c.height }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(600000);
  await page.goto(url);
  await page.waitForSelector('#menu:not([hidden])', { timeout: 300000 });
  await page.evaluate(async ({ width, height }) => {
    const S = window.__JESUS_SIM__.session;
    const H = window.__THREE_GAME_TEST_HOOKS__;
    const th = window.__JESUS_SIM__.terrainHeight;
    const portrait = height > width * 1.2;
    const square = !portrait && height > width * 0.8;
    // Holy Levitation in the village square: a villager floats, arms up, while Jesus lifts him
    await H.setState('miracle-levitate');
    H.hideDebugUi(true);
    S.romans.setActive(false);
    S.loop.stop();
    S.clock = 0.36; // warm late-morning light
    const wl = S.npcs.animals?.wildlife;
    if (wl?.birdMesh) wl.birdMesh.visible = false; // pigeons sitting flat on the square read as litter in a still
    const cam = S.camera;
    S.pausedForScreenshot = true;
    // landscape: Jesus left of centre, the villager up right, the title over the sky on the left;
    // portrait and square: a step further back so both fit under a centred title
    const shot = portrait ? { at: [4.4, 1.0, -1.0], look: [1.2, 3.1, 9.0], fov: 64 }
      : square ? { at: [4.6, 1.0, 0.2], look: [1.2, 3.9, 9.0], fov: 66 }
        : { at: [5.0, 1.0, 2.0], look: [1.0, 3.0, 9.0], fov: cam.fov };
    cam.fov = shot.fov;
    cam.aspect = width / height;
    cam.updateProjectionMatrix();
    cam.position.set(shot.at[0], th(shot.at[0], shot.at[2]) + shot.at[1], shot.at[2]);
    cam.lookAt(...shot.look);
    cam.updateMatrixWorld();
    // loose props (jars, barrels, baskets) right in front of the lens would hide the scene: shrink them away
    const zero = cam.matrix.clone().makeScale(0, 0, 0);
    for (const pr of S.world.propSystem.props) {
      const t = pr.body.translation();
      if (Math.hypot(t.x - cam.position.x, t.z - cam.position.z) < 4.5) {
        pr.mesh.setMatrixAt(pr.index, zero);
        pr.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    S.world.update(0, S.simTime || 0, cam.position, cam.far);
    S.dayCycle.apply(S.clock, cam.position, cam.far);
    S.render();
    // nothing but the picture and the title
    const style = document.createElement('style');
    style.textContent = `body > *:not(canvas):not(#cover-title):not(#app):not(#game) { visibility: hidden !important; }
      #hud, #toasts, #banner, #bubbles, .bubble, #waypoint, #menu, #fps, #lock-hint { display: none !important; }
      #cover-shade { position: fixed; inset: 0; pointer-events: none; z-index: 50; background: ${portrait || square ? 'linear-gradient(180deg, rgba(30,14,4,.55) 0%, rgba(30,14,4,.12) 30%, rgba(30,14,4,0) 50%)' : 'radial-gradient(ellipse 60% 70% at 18% 20%, rgba(30,14,4,.55), rgba(30,14,4,0) 70%)'}; }
      #cover-title { position: fixed; ${portrait || square ? 'left: 0; right: 0; text-align: center;' : 'left: 4.5%; text-align: left;'} top: ${portrait ? 5 : square ? 5 : 8}%; z-index: 51; color: #fff6df; pointer-events: none;
        font: 700 ${portrait ? 112 : square ? 100 : 160}px/0.92 Georgia, 'Palatino Linotype', serif; letter-spacing: .03em;
        text-shadow: 0 ${portrait ? 6 : 8}px 0 #6b3a12, 0 0 2px #6b3a12, 0 16px 42px rgba(0,0,0,.65); }`;
    document.head.appendChild(style);
    const shade = document.createElement('div');
    shade.id = 'cover-shade';
    document.body.appendChild(shade);
    const title = document.createElement('div');
    title.id = 'cover-title';
    title.innerHTML = 'JESUS<br>SIMULATOR';
    document.body.appendChild(title);
  }, { width: c.width, height: c.height });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/${c.name}.png` });
  console.log(`${outDir}/${c.name}.png`);
  await page.close();
}
await browser.close();
