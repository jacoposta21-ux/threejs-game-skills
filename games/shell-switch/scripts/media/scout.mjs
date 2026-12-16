// Quick framing check: a few stills per shot. usage: node scout.mjs <outDir> [portrait] (ONLY=a,b)
import { openDirector } from './director.mjs';
import { SHOTS } from './shots.mjs';
const out = process.argv[2];
const portrait = process.argv[3] === 'portrait';
const { browser, page, errors } = await openDirector(portrait ? { width: 540, height: 810, portrait } : { width: 960, height: 540 });
const ONLY = process.env.ONLY?.split(',');
for (const s of SHOTS) {
  if (ONLY && !ONLY.includes(s.name)) continue;
  await page.evaluate(s.setup, portrait ? 1.25 : 1);
  const marks = [10, Math.floor(s.frames / 2), s.frames - 1];
  for (let i = 0; i < s.frames; i += 1) {
    if (s.frame) await page.evaluate(s.frame, i);
    await page.evaluate(() => window.__T.step(1 / 30));
    if (marks.includes(i)) await page.screenshot({ path: `${out}/${s.name}-${i}.jpg`, quality: 80 });
  }
  console.log(s.name, 'done');
}
console.log('errors', errors.join(' | ') || 'none');
await browser.close();
