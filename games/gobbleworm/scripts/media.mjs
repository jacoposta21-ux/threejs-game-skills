// node scripts/media.mjs covers | node scripts/media.mjs video <1920x1080|1080x1620> : store art rendered from the real game.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [mode = 'covers', size = '1920x1080'] = process.argv.slice(2);
mkdirSync('release/store', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_BROWSERS_PATH ? '/opt/pw-browsers/chromium' : undefined, args: ['--enable-unsafe-swiftshader'] });
async function open(w, h) {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => console.log('PAGEERROR', e.stack));
  await p.goto(`${process.env.GAME_URL || 'http://127.0.0.1:5188'}/?lang=en`); await p.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 1);
  await p.evaluate(() => { const h = window.__THREE_GAME_TEST_HOOKS__; h.setPausedForScreenshot(true); window.G = h.game; }); return p;
}
if (mode === 'covers') {
  const shots = [['cover-1920x1080', 1920, 1080, { pos: [-4.5, 6.2, 16.5], look: [0.9, 6.3, 0], fov: 53 }], ['cover-800x1200', 800, 1200, { pos: [-3, 7, 18], look: [0.3, 4.7, 0], fov: 52 }], ['cover-800x800', 800, 800, { pos: [-3, 6.4, 15.5], look: [0.3, 5.7, 0], fov: 60 }]];
  for (const [name, w, h, c] of shots) {
    const p = await open(w, h);
    await p.evaluate(async (c) => {
      const g = G, H = window.__THREE_GAME_TEST_HOOKS__; H.seed(12); H.setState('active-play-0'); const wm = g.worm, W = g.world;
      wm.r = wm.viewR = 2.5; wm.segs = 15; wm.reset(0, 18); wm.cool = 0; wm.leapT = -1; g.st.speed = 13;
      const cx = 0, cz = 6; // staged on the meadow in front of the farm road, facing the camera
      for (const it of W.items) { const d = Math.hypot(it.x - cx, it.z - cz); if (d < 7 || (it.z > cz - 1 && Math.abs(it.x - cx) < 9)) { it.state = 2; it.mesh.setMatrixAt(it.idx, new it.mesh.matrixWorld.constructor().makeScale(0, 0, 0)); it.mesh.instanceMatrix.needsUpdate = true; } }
      wm.reset(-6, -13); wm.dirX = 0.35; wm.dirZ = 0.94; wm.path = []; for (let i = 0; i < 500; i++) wm.path.push(-6 - i * 0.07, wm.wave(-i * 0.2), -13 - i * 0.188);
      for (let i = 0; i < 24; i++) wm.update(1 / 60, 0.35, 0.94, 13, 1); wm.leap(); wm.leapH = 7.2; for (let i = 0; i < 27; i++) wm.update(1 / 60, 0.3, 0.95, 12, 1);
      const ox = wm.x, oz = wm.z; wm.pitch = -0.5; wm.pose(0.016, 1, 0); wm.head.rotation.y -= 0.42; wm.head.position.y += 0.7; wm.top.rotation.x = -0.4; wm.jaw.rotation.x = 0.62; wm.lids.forEach((l) => { l.visible = false; }); wm.pupils.forEach((q) => { q.position.y = 1.08; q.position.z = 1.17; });
      // flying snacks around the mouth
      const put = (type, n, x, y, z, rot, s, rx = 0, rz = 0) => { const it = W.items.filter((q) => q.type === type)[n]; if (!it) return; Object.assign(it, { x: ox + x, y, z: oz + z, rot, s, tx: rx, tz: rz, state: 0, hp: it.max }); W.write(it); };
      put('cow', 0, -5.2, 4.6, 2.6, 0.5, 1.25, 0.3, 0.5); put('chicken', 0, 4.4, 7.6, 1.6, 3.6, 1.8, 0.4, -0.4); put('chicken', 1, -2.8, 2.4, 6, 0.2, 1.7, 0, 0.5); put('tractor', 0, 6, 4.6, 0.5, 3.7, 1.2, 0.3, -0.4); put('pumpkin', 0, 3, 2.6, 5.4, 0, 1.8, 0.4, 0.3); put('sheep', 0, 4.8, 1.2, 4, 3.4, 1.35, 0, 0.3); put('hay', 0, -6.4, 3, 1, 0.5, 1.3, 0.5, 0.5);
      put('barn', 0, 13, 0, -17, -0.35, 1); put('windmill', 0, -13, 0, -13, 0.3, 1.1); put('farmhouse', 0, -21, 0, -20, 0.5, 1.1); put('silo', 0, 5, 0, -22, 0, 1.1);
      W.flush(); g.fx.burst(ox - 1, 1, oz - 3.5, 60, 0x8a5a35, 0.6, 15, 3); g.fx.gold(ox + 1, 2, oz + 3, 14, 0.6); g.fx.puff(ox - 1, oz - 3.5, 16, 0xa9744a, 1.8, 7); for (let i = 0; i < 14; i++) g.fx.update(1 / 60);
      const L = g.camera; g.render = () => { g.renderer.setPixelRatio(1); g.renderer.setSize(innerWidth, innerHeight, false); L.fov = c.fov; L.aspect = innerWidth / innerHeight; L.position.set(ox + c.pos[0], c.pos[1], oz + c.pos[2]); L.lookAt(ox + c.look[0], c.look[1], oz + c.look[2]); L.updateProjectionMatrix(); g.sun.position.set(ox - 14, 34, oz + 30); g.sun.target.position.set(ox, 0, oz); const s = g.sun.shadow.camera; s.left = s.bottom = -34; s.right = s.top = 34; s.updateProjectionMatrix(); g.renderer.render(g.scene, L); };
      document.querySelectorAll('#hud,#shop,#banner,#toast').forEach((e) => { e.style.display = 'none'; });
      const t = document.createElement('div'); t.textContent = 'GOBBLEWORM'; const wide = innerWidth > innerHeight * 1.2, fs = innerWidth * (wide ? 0.118 : 0.142);
      t.style.cssText = `position:absolute;left:0;right:0;bottom:${wide ? 1.5 : 3}%;text-align:center;font-size:${fs}px;line-height:1;letter-spacing:.01em;color:#ffd23f;-webkit-text-stroke:${fs * 0.2}px #2a1740;paint-order:stroke fill;filter:drop-shadow(0 ${fs * 0.07}px 0 #2a1740);z-index:9`; document.body.append(t); g.render();
    }, c);
    await p.waitForTimeout(700); await p.screenshot({ path: `release/store/${name}.png` }); await p.close(); console.log(name);
  }
} else {
  const [w, h] = size.split('x').map(Number), dir = `artifacts/frames-${size}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const p = await open(w, h), FPS = 30, clips = [['active-play-0', 4.5, 'boss'], ['active-play-1', 4, ''], ['active-play-2', 3.5, ''], ['active-play-3', 3.5, ''], ['active-play-4', 3, '']]; let n = 0;
  await p.evaluate(() => { document.querySelectorAll('#hud,#shop,#banner,#toast,#hurt').forEach((e) => { e.style.display = 'none'; }); });
  for (const [state, sec, kind] of clips) {
    await p.evaluate(([s, k]) => { const H = window.__THREE_GAME_TEST_HOOKS__; H.seed(21); H.setState(s); const g = G; g.phase = 'play'; g.time = g.maxTime = 60; g.st.bite *= 2.5; g.xp = 320; g.level = 4; g.worm.r = g.st.r * 1.115 ** 3; g.worm.segs = 21; g.memo = { t: 0, it: null, x: 0, z: 0 }; g.zoom = 1; window.K = k; for (let i = 0; i < 30; i++) g.render(1 / 60); }, [state, kind]);
    for (let f = 0; f < sec * FPS; f++) {
      const d = await p.evaluate((f) => { const g = G; for (let i = 0; i < 2; i++) { let [x, z, l] = g.bot(1, g.memo); if (f % 38 === 6 && !i) l = true; g.step(1 / 60, x, z, l); g.slow = 0; g.fx.update(1 / 60); } g.render(1 / 30); return g.canvas.toDataURL('image/jpeg', 0.93); }, f);
      writeFileSync(`${dir}/${String(n++).padStart(4, '0')}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
    }
    console.log(state, n);
  }
  const cover = w > h ? 'release/store/cover-1920x1080.png' : 'release/store/cover-800x1200.png';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', String(FPS), '-t', '0.6', '-i', cover, '-framerate', String(FPS), '-i', `${dir}/%04d.jpg`, '-filter_complex', `[0]scale=${w}:${h},setsar=1[a];[1]scale=${w}:${h},setsar=1[b];[a][b]concat=n=2:v=1`, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', `release/store/preview-${size}.mp4`]);
  rmSync(dir, { recursive: true, force: true });
}
await b.close();
