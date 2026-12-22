/**
 * Short recipes for the first five paintings (run after fit.ts).
 *
 * fit.ts optimises closeness to the painting, which can cost 12–16 pours for a
 * single colour. The first five works teach the game, so there each colour is
 * re-fitted to the SHORTEST recipe (fewest pours) whose mix stays within ΔE 5 of
 * the fitted colour (≥ 95 %, "Great" on the in-game scale); among recipes of that
 * length the one closest to the painting's own colour wins. A short recipe may
 * not drift from the painting's colour by more than 3 ΔE beyond the fitted one
 * (or must stay within ΔE 6 of it). The target becomes the
 * exact mix of that recipe, so it still scores 100 % and stays reachable by
 * construction. Pigment kits, masks and every later painting are unchanged.
 *
 * Usage: npx tsx tools/artworks/quick_recipes.ts   (rewrites src/data/artworks.json)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { deltaE2000, hexToRgb, rgbToHex, rgbToLab } from '../../src/colors/ColorMath';
import { PIGMENT_COUNT } from '../../src/colors/Pigments';
import { MAX_RECIPE_UNITS } from '../../src/art/ArtworkTypes';

const FIRST = 5;
const MAX_DE_FROM_FIT = 5;
const MAX_EXTRA_DRIFT = 3;
const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '../../src/data/artworks.json');
const db = JSON.parse(readFileSync(file, 'utf8'));

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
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

const first = [...db.artworks].sort((a: any, b: any) => a.order - b.order).slice(0, FIRST);
for (const a of first) {
  let before = 0, after = 0;
  // Early works keep at most as many distinct pigments per colour as fit.ts allowed.
  const maxDistinct = a.order < 2 ? 2 : 3;
  for (const g of a.groups) {
    before += Object.values(g.recipe as Record<string, number>).reduce((s, x) => s + x, 0);
    const fit = rgbToLab(hexToRgb(g.target));
    const orig = rgbToLab(hexToRgb(g.original));
    let best: { n: number; dO: number; units: number[]; rgb: [number, number, number] } | null = null;
    for (const c of combos(a.pigments.length, MAX_RECIPE_UNITS)) {
      const nz = c.filter((x) => x > 0);
      if (nz.length > maxDistinct || nz.reduce(gcd) !== 1) continue;
      const n = nz.reduce((s, x) => s + x, 0);
      if (best && n > best.n) continue;
      const units = new Array(PIGMENT_COUNT).fill(0);
      a.pigments.forEach((p: number, i: number) => (units[p] = c[i]));
      const mix = mixPigments(units);
      const lab = rgbToLab(mix.rgb);
      if (deltaE2000(lab, fit) > MAX_DE_FROM_FIT) continue;
      const dO = deltaE2000(lab, orig);
      if (dO > Math.max(g.fitDeltaE + MAX_EXTRA_DRIFT, 6)) continue;
      if (!best || n < best.n || dO < best.dO) best = { n, dO, units, rgb: mix.rgb };
    }
    if (!best) continue; // keep the fitted recipe
    const old = Object.values(g.recipe as Record<string, number>).reduce((s, x) => s + x, 0);
    if (best.n >= old) {
      after += old;
      continue;
    }
    g.recipe = Object.fromEntries(best.units.map((u, p) => [p, u]).filter(([, u]) => u > 0));
    g.target = rgbToHex(best.rgb);
    g.fitDeltaE = Math.round(best.dO * 100) / 100;
    after += best.n;
  }
  console.log(`${a.id.padEnd(20)} pours for 100 %: ${before} → ${after}`);
}
writeFileSync(file, JSON.stringify(db));
