// Frame-exact 30 fps trailer capture from the real game (scripted shots in shots.mjs).
// usage: node trailer.mjs <landscape|portrait> <outDir>   (ONLY=shot,shot to re-render some)
import fs from 'node:fs';
import { openDirector } from './director.mjs';
import { SHOTS } from './shots.mjs';

const mode = process.argv[2] ?? 'landscape';
const out = process.argv[3];
fs.mkdirSync(out, { recursive: true });
const portrait = mode === 'portrait';
const size = portrait ? { width: 1080, height: 1620 } : { width: 1920, height: 1080 };
const { browser, page, errors } = await openDirector({ ...size, portrait });
const ONLY = process.env.ONLY?.split(',');
let frame = 0;
for (const s of SHOTS) {
  if (ONLY && !ONLY.includes(s.name)) { frame += s.frames; continue; }
  await page.evaluate(s.setup, portrait ? 1.3 : 1);
  for (let i = 0; i < s.frames; i += 1) {
    if (s.frame) await page.evaluate(s.frame, i);
    await page.evaluate(() => window.__T.step(1 / 30));
    await page.screenshot({ path: `${out}/f${String(frame).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 92 });
    frame += 1;
  }
  console.log(s.name, 'to frame', frame);
}
console.log('frames', frame, 'errors', errors.join(' | ') || 'none');
await browser.close();
