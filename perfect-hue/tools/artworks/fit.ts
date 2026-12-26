/**
 * Perfect Hue — Art Restoration: recipe fitter.
 *
 * Reads catalog.json (metadata + licence) and segments.json (colour groups from
 * segment.py), orders the campaign by real palette difficulty, chooses the
 * pigments the player brings to each painting, and finds for every colour group
 * an integer recipe whose Kubelka–Munk mix (the exact mixer used in game) is the
 * closest reachable colour. The target shown to the player IS that reachable
 * mix, so every target is solvable by construction; `fitDeltaE` records how far
 * it sits from the painting's own colour.
 *
 * Usage: npx tsx tools/artworks/fit.ts  →  src/data/artworks.json
 *        then python3 tools/artworks/cleanup_labels.py (mask cleanup, recomputes areas)
 *        then npx tsx tools/artworks/quick_recipes.ts (short recipes for the first five works)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { deltaE2000, type Lab } from '../../src/colors/ColorMath';
import { rgbToHex } from '../../src/colors/ColorMath';
import { PIGMENT_COUNT, PIGMENT_UNLOCK_ORDER, PIGMENTS, P } from '../../src/colors/Pigments';
import { MAX_RECIPE_UNITS } from '../../src/art/ArtworkTypes';
import { unlockedCount } from '../../src/art/Progression';

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(join(here, 'catalog.json'), 'utf8'));
const segments = JSON.parse(readFileSync(join(here, 'segments.json'), 'utf8'));

interface Group { hex: string; lab: Lab; area: number; lum: number; regions: number; seed: [number, number] }

const mixCache = new Map<string, Lab>();
function labOf(u: number[]): Lab {
  const k = u.join(',');
  let v = mixCache.get(k);
  if (!v) {
    v = mixPigments(u).lab;
    mixCache.set(k, v);
  }
  return v;
}

const total = (u: number[]) => u.reduce((a, b) => a + b, 0);
const distinct = (u: number[]) => u.filter((x) => x > 0).length;

/** Integer recipe search: seeded from single pigments and pairs, refined by hill-climbing. */
/**
 * Effort model: each pour is one action. Up to `comfy` units a recipe costs almost
 * nothing extra; beyond it every unit must buy a visible gain in accuracy. Early
 * paintings use a low `comfy`, so their first colours take only a few pours.
 */
interface Effort { comfy: number; perUnit: number }
function effortFor(order: number): Effort {
  if (order === 0) return { comfy: 6, perUnit: 0.35 };
  if (order < 3) return { comfy: 8, perUnit: 0.25 };
  if (order < 5) return { comfy: 10, perUnit: 0.2 };
  return { comfy: 12, perUnit: 0.15 };
}
let effort: Effort = { comfy: 12, perUnit: 0.3 };

function fitRecipe(target: Lab, pigs: number[], maxDistinct: number, quick = false): { units: number[]; dE: number } {
  let best = { units: [] as number[], dE: Infinity, score: Infinity };
  const score = (u: number[]) => {
    const n = total(u);
    if (n < 1 || n > MAX_RECIPE_UNITS || distinct(u) > maxDistinct) return Infinity;
    // Small preference for simpler recipes when colours are equally close; units
    // beyond the comfortable amount must pay for themselves in accuracy.
    return deltaE2000(labOf(u), target) + 0.08 * distinct(u) + 0.01 * n + effort.perUnit * Math.max(0, n - effort.comfy);
  };
  const consider = (u: number[]) => {
    const s = score(u);
    if (s < best.score) best = { units: u.slice(), dE: deltaE2000(labOf(u), target), score: s };
    return s;
  };
  const starts: number[][] = [];
  for (const p of pigs) {
    const u = new Array(PIGMENT_COUNT).fill(0);
    u[p] = 1;
    starts.push(u);
  }
  const ratios = quick ? [1, 2, 4] : [1, 2, 3, 4, 5, 6, 8];
  for (let i = 0; i < pigs.length; i++)
    for (let j = i + 1; j < pigs.length; j++)
      for (const a of ratios)
        for (const b of ratios) {
          if (a + b > MAX_RECIPE_UNITS) continue;
          const u = new Array(PIGMENT_COUNT).fill(0);
          u[pigs[i]] = a;
          u[pigs[j]] = b;
          starts.push(u);
        }
  // Very unequal pairs (a tint of white, a touch of black): unreachable by
  // single-unit hill climbing from the small seeds above.
  for (const p of pigs)
    for (const q of pigs) {
      if (p === q) continue;
      for (const k of quick ? [8, 15] : [7, 9, 10, 11, 12, 13, 14, 15]) {
        const u = new Array(PIGMENT_COUNT).fill(0);
        u[p] = k;
        u[q] = 1;
        starts.push(u);
      }
    }
  starts.sort((x, y) => score(x) - score(y));
  for (const s of starts.slice(0, quick ? 3 : 10)) {
    let cur = s.slice();
    let cs = consider(cur);
    for (let iter = 0; iter < 200; iter++) {
      let moved = false;
      for (const p of pigs) {
        for (const d of [1, -1]) {
          const u = cur.slice();
          u[p] += d;
          if (u[p] < 0) continue;
          const sc = consider(u);
          if (sc < cs - 1e-9) { cur = u; cs = sc; moved = true; }
        }
        for (const q of pigs) {
          if (q === p || cur[p] <= 0) continue;
          const u = cur.slice();
          u[p]--;
          u[q]++;
          const sc = consider(u);
          if (sc < cs - 1e-9) { cur = u; cs = sc; moved = true; }
        }
      }
      if (!moved) break;
    }
  }
  return { units: best.units, dE: best.dE };
}

/** Area-weighted fit error of a palette over all groups (cheap search). */
function paletteCost(groups: Group[], pigs: number[], maxDistinct: number): number {
  let c = 0;
  for (const g of groups) c += fitRecipe(g.lab, pigs, maxDistinct, true).dE * (0.5 + Math.sqrt(g.area));
  return c;
}

function maxDistinctFor(order: number): number {
  if (order < 2) return 2;
  if (order < 12) return 3;
  return 4;
}
function maxPigmentsFor(order: number): number {
  if (order < 5) return 5;
  if (order < 15) return 6;
  if (order < 30) return 7;
  return 8;
}
// ---------------------------------------------------------------- difficulty & order
const chroma = (l: Lab) => Math.hypot(l[1], l[2]);
function difficulty(id: string): number {
  const gs: Group[] = segments[id].groups;
  let minSep = Infinity;
  for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) minSep = Math.min(minSep, deltaE2000(gs[i].lab, gs[j].lab));
  const muted = gs.filter((g) => chroma(g.lab) < 18).length / gs.length;
  const skin = gs.filter((g) => { const h = (Math.atan2(g.lab[2], g.lab[1]) * 180) / Math.PI; return g.lab[0] > 45 && chroma(g.lab) > 12 && chroma(g.lab) < 45 && h > 40 && h < 75; }).length;
  return gs.length * 10 + muted * 14 + skin * 3 + Math.max(0, 12 - minSep) * 1.5;
}

const arts = catalog.artworks as any[];
const tutorial = arts[0];
const rest = arts.slice(1).sort((a, b) => difficulty(a.id) - difficulty(b.id));
// Alternate rhythm: after every three steps up, slot in a gentler work from later in the list.
const ordered = [tutorial, ...rest];
// Few colours, but large flat areas that are dull to paint: kept for the last part of the campaign.
const late = ordered.findIndex((a) => a.id === 'fine-wind');
ordered.splice(47, 0, ...ordered.splice(late, 1));

const out: any[] = [];
let worst = 0;
ordered.forEach((a, order) => {
  const seg = segments[a.id];
  const groups: Group[] = seg.groups;
  const unlocked = PIGMENT_UNLOCK_ORDER.slice(0, unlockedCount(order));
  const newPigment = order > 0 && unlockedCount(order) > unlockedCount(order - 1) ? unlocked[unlocked.length - 1] : -1;
  const maxD = maxDistinctFor(order);
  effort = effortFor(order);
  // Greedy palette: white and black always, then the pigment that helps most.
  const pigs: number[] = [P.TitaniumWhite, P.IvoryBlack];
  if (newPigment >= 0 && !pigs.includes(newPigment)) pigs.push(newPigment);
  const limit = Math.min(maxPigmentsFor(order), unlocked.length);
  while (pigs.length < limit) {
    let bestP = -1, bestC = Infinity;
    for (const p of unlocked) {
      if (pigs.includes(p)) continue;
      const c = paletteCost(groups, [...pigs, p], maxD);
      if (c < bestC) { bestC = c; bestP = p; }
    }
    if (bestP < 0) break;
    pigs.push(bestP);
  }
  // Remedy for hard palettes: while some colour is still far off, bring one more
  // unlocked pigment if it brings that colour substantially closer (max 9 jars).
  const worstOf = (ps: number[]) => Math.max(...groups.map((g) => fitRecipe(g.lab, ps, maxD + (order >= 5 ? 1 : 0), true).dE));
  for (let extra = 0; extra < 2 && pigs.length < 9; extra++) {
    const w0 = worstOf(pigs);
    if (w0 < 6) break;
    let bestP = -1, bestW = w0 - 2;
    for (const p of unlocked) {
      if (pigs.includes(p)) continue;
      const w = worstOf([...pigs, p]);
      if (w < bestW) { bestW = w; bestP = p; }
    }
    if (bestP < 0) break;
    pigs.push(bestP);
  }
  pigs.sort((x, y) => PIGMENT_UNLOCK_ORDER.indexOf(x) - PIGMENT_UNLOCK_ORDER.indexOf(y));
  const fitted = groups.map((g) => {
    let r = fitRecipe(g.lab, pigs, maxD);
    // A fourth pigment only for colours that clearly need it (later paintings).
    if (r.dE > 4 && order >= 5) {
      const r4 = fitRecipe(g.lab, pigs, maxD + 1);
      if (r4.dE < r.dE - 1) r = r4;
    }
    const mix = mixPigments(r.units);
    worst = Math.max(worst, r.dE);
    return {
      target: rgbToHex(mix.rgb),
      original: g.hex,
      fitDeltaE: Math.round(r.dE * 100) / 100,
      recipe: Object.fromEntries(r.units.map((u, p) => [p, u]).filter(([, u]) => u > 0)),
      area: g.area,
      lum: g.lum,
      regions: g.regions,
      seed: g.seed,
    };
  });
  const used = new Set<number>();
  for (const f of fitted) for (const k of Object.keys(f.recipe)) used.add(+k);
  // Bring only pigments some recipe needs (plus the newly introduced one).
  const palette = pigs.filter((p) => used.has(p) || p === newPigment || p === P.TitaniumWhite);
  const pass = order < 10 ? 90 : order < 30 ? 91 : 92;
  out.push({
    id: a.id, order, title: a.title, artist: a.artist, year: a.year, movement: a.movement, technique: a.technique,
    museum: a.museum, description: a.description, fact: a.fact, hall: a.hall,
    width: seg.width, height: seg.height, labelScale: seg.labelScale,
    pigments: palette, newPigment: newPigment >= 0 ? newPigment : undefined, pass,
    groups: fitted,
    credit: { source: 'Wikimedia Commons', file: a.source.file, url: a.source.url, license: 'Public domain', licenseTemplates: a.source.licenseTemplates,
      note: 'Faithful photographic reproduction of a two-dimensional public-domain work.' },
  });
  console.log(String(order + 1).padStart(2), a.id.padEnd(24), groups.length, 'groups', palette.map((p) => PIGMENTS[p].symbol).join(' '), 'max ΔE', Math.max(...fitted.map((f) => f.fitDeltaE)).toFixed(1));
});
mkdirSync(join(here, '../../src/data'), { recursive: true });
writeFileSync(join(here, '../../src/data/artworks.json'), JSON.stringify({ halls: catalog.halls, artworks: out }));
console.log('worst fit ΔE', worst.toFixed(2));
