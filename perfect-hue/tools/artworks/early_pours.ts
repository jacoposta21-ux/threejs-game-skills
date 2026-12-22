/**
 * Fewest pours needed to finish each of the first five paintings, by exhaustive
 * search over each painting's own pigment kit (up to 16 parts per colour).
 * Writes artifacts/early-pours.md.   Usage: npx tsx tools/artworks/early_pours.ts
 */
import { writeFileSync } from 'node:fs';
import data from '../../src/data/artworks.json';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { deltaE2000, hexToRgb, rgbToLab } from '../../src/colors/ColorMath';
import { accuracyFromDeltaE } from '../../src/colors/ColorAccuracy';
import { PIGMENT_COUNT } from '../../src/colors/Pigments';

const LEVELS = [90, 95, 99];
function* combos(n: number, max: number, cur: number[] = []): Generator<number[]> {
  if (cur.length === n) {
    if (cur.some((x) => x > 0)) yield cur.slice();
    return;
  }
  const used = cur.reduce((a, b) => a + b, 0);
  for (let u = 0; u <= max - used; u++) {
    cur.push(u);
    yield* combos(n, max, cur);
    cur.pop();
  }
}
const rows: string[] = ['# Pours needed for the first five paintings', '', 'Exhaustive search over each painting\'s pigment kit (≤ 16 parts per colour). "Pass" is the painting\'s restore threshold; 95 % is "Great"; 99 % is practically exact.', '', '| # | Painting | Pass (%) | Pours to pass | Pours to 95 % | Pours to 99 % | Suggested recipes (total) |', '|---|---|---|---|---|---|---|'];
const first = [...(data as any).artworks].sort((a: any, b: any) => a.order - b.order).slice(0, 5);
first.forEach((a: any, i: number) => {
  const tot = LEVELS.map(() => 0);
  const lv = [a.pass, 95, 99];
  let suggested = 0;
  for (const g of a.groups) {
    suggested += Object.values(g.recipe as Record<string, number>).reduce((s: number, x: number) => s + x, 0);
    const T = rgbToLab(hexToRgb(g.target));
    const best = lv.map(() => Infinity);
    for (const c of combos(a.pigments.length, 16)) {
      const n = c.reduce((s, x) => s + x, 0);
      if (best.every((b) => b <= n)) continue;
      const u = new Array(PIGMENT_COUNT).fill(0);
      a.pigments.forEach((p: number, k: number) => (u[p] = c[k]));
      const acc = accuracyFromDeltaE(deltaE2000(rgbToLab(mixPigments(u).rgb), T));
      lv.forEach((l, k) => {
        if (acc >= l - 1e-9 && n < best[k]) best[k] = n;
      });
    }
    best.forEach((b, k) => (tot[k] += b));
  }
  rows.push(`| ${i + 1} | ${a.title} | ${a.pass} | ${tot[0]} | ${tot[1]} | ${tot[2]} | ${suggested} |`);
  console.log(a.id, tot, suggested);
});
writeFileSync('artifacts/early-pours.md', rows.join('\n') + '\n');
