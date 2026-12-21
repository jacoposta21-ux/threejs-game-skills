import { mixCached } from './PigmentMixer';
import { rgbToHex, deltaE2000, type Lab } from './ColorMath';
import { nameColor, categorize } from './ColorNaming';
import { fractions, compTotal, type Composition } from '../core/Liquid';
import type { ColorEntry } from '../services/SaveManager';

/** Perceptual clustering radius: mixtures closer than this count as the same colour. */
export const DISCOVERY_RADIUS = 7;
export const COLLECTION_CAP = 500;

/**
 * Colour encyclopedia. A mixture becomes a discovery only if it is perceptually
 * distinct (CIEDE2000 ≥ DISCOVERY_RADIUS) from every colour already collected,
 * which keeps the collection meaningful instead of thousands of near-duplicates.
 */
export class ColorCollection {
  constructor(private entries: ColorEntry[]) {}

  get all(): ColorEntry[] {
    return this.entries;
  }

  nearest(lab: Lab): { entry: ColorEntry; dE: number } | null {
    let best: ColorEntry | null = null, bestD = Infinity;
    for (const e of this.entries) {
      const d = deltaE2000(lab, e.lab);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best ? { entry: best, dE: bestD } : null;
  }

  /** Try to add the colour of `comp`. Returns the new entry, or null if not new. */
  discover(comp: Composition, source: ColorEntry['source'], now = new Date()): ColorEntry | null {
    if (compTotal(comp) <= 0 || this.entries.length >= COLLECTION_CAP) return null;
    const mix = mixCached(comp);
    const near = this.nearest(mix.lab);
    if (near && near.dE < DISCOVERY_RADIUS) return null;
    const f = fractions(comp);
    const count = f.filter((x) => x > 0.001).length;
    const pure = count === 1 && (f[0] > 0.99 || f[1] > 0.99 || f[2] > 0.99);
    const hex = rgbToHex(mix.rgb);
    const entry: ColorEntry = {
      id: `${hex}-${now.getTime().toString(36)}`,
      hex,
      name: nameColor(mix.lab),
      category: categorize(mix.lab, count, pure),
      recipe: f.map((x) => Math.round(x * 1000) / 1000),
      date: now.toISOString(),
      lab: [Math.round(mix.lab[0] * 100) / 100, Math.round(mix.lab[1] * 100) / 100, Math.round(mix.lab[2] * 100) / 100],
      source,
    };
    this.entries.push(entry);
    return entry;
  }
}

/** Human-readable recipe like "3 Yellow : 1 Red" from fractions. */
export function recipeText(recipe: number[], names = ['Red', 'Yellow', 'Blue', 'White', 'Black']): string {
  const parts = recipe.map((v, i) => ({ v, n: names[i] })).filter((p) => p.v > 0.001).sort((a, b) => b.v - a.v);
  if (!parts.length) return '—';
  // Express as small integer ratio when possible.
  for (let den = 1; den <= 12; den++) {
    const min = Math.min(...parts.map((p) => p.v));
    const ints = parts.map((p) => (p.v / min) * den);
    if (ints.every((x) => Math.abs(x - Math.round(x)) < 0.04)) return parts.map((p, i) => `${Math.round(ints[i])} ${p.n}`).join(' : ');
  }
  return parts.map((p) => `${Math.round(p.v * 100)}% ${p.n}`).join(' · ');
}
