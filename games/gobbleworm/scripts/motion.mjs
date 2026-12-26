// Real mouse input, real time: plays, then tiles frames so motion can be inspected.
import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_BROWSERS_PATH ? '/opt/pw-browsers/chromium' : undefined, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.stack));
await p.goto('http://127.0.0.1:5188'); await p.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 3);
const log = [];
for (let i = 0; i < 12; i++) {
  await p.mouse.move(320 + Math.cos(i * 0.7) * 200, 180 + Math.sin(i * 0.7) * 120, { steps: 3 });
  if (i % 4 === 2) await p.mouse.click(320 + Math.cos(i * 0.7) * 200, 180 + Math.sin(i * 0.7) * 120);
  await p.waitForTimeout(260); await p.screenshot({ path: `artifacts/s/m${String(i).padStart(2, '0')}.png` });
  log.push(await p.evaluate(() => { const d = window.__THREE_GAME_DIAGNOSTICS__; return [d.frame, +d.elapsed.toFixed(1), +d.player.position.y.toFixed(1), d.eaten, d.phase]; }));
}
console.log(JSON.stringify(log)); await b.close();
execSync('ffmpeg -v error -y -framerate 1 -i artifacts/s/m%02d.png -vf tile=4x3 -frames:v 1 artifacts/motion.png');
