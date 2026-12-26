// Renders preview footage frame by frame, so slow machines still get smooth video.
// node scripts/film.mjs <W>x<H> <outDir> [shotIndex,shotIndex...]    (dev server must be running)
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [W, H] = process.argv[2].split('x').map(Number);
const out = process.argv[3];
const only = process.argv[4]?.split(',').map(Number);
const FPS = 30;
// mountain, zone, metres into the zone, size, seconds
export const SHOTS = [
  [0, 0, 120, 4.4, 2.2],
  [0, 1, 250, 8.4, 2.4],
  [0, 1, 532, 10.6, 2.3],
  [0, 3, 300, 19.5, 2.6],
  [0, 5, 380, 32, 3.0],
  [1, 3, 330, 20, 1.6],
  [2, 5, 300, 33, 1.6],
  [0, 5, 798, 40, 2.7],
];
const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const p = await b.newPage({ viewport: { width: W, height: H } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.route('**/sdk.crazygames.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.__cgSdk="fail"' }));
await p.goto(process.env.URL ?? 'http://127.0.0.1:5188/');
await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
await p.waitForTimeout(700);
await p.addStyleTag({ content: '.todo,.corner,.tip,.toast,.surge .key,.sq{display:none!important}' });
for (const [i, s] of SHOTS.entries()) {
  if (only && !only.includes(i)) continue;
  const dir = `${out}/s${i}`;
  mkdirSync(dir, { recursive: true });
  await p.evaluate((a) => window.__THREE_GAME_TEST_HOOKS__.filmStart(a[0], a[1], a[2], a[3]), s);
  const n = Math.round(s[4] * FPS);
  const t = Date.now();
  for (let f = -10; f < n; f += 1) {
    await p.evaluate((dt) => {
      window.__THREE_GAME_TEST_HOOKS__.filmFrame(dt);
      // DOM animations follow the film clock too.
      for (const a of document.getAnimations()) { a.pause(); a.currentTime = Number(a.currentTime ?? 0) + dt * 1000; }
    }, 1 / FPS);
    if (f < 0) continue; // let the HUD settle after the jump
    await p.screenshot({ path: `${dir}/${String(f).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 94 });
  }
  console.log(`shot ${i}: ${n} frames, ${((Date.now() - t) / n).toFixed(0)} ms each`);
}
await b.close();
