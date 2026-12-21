import type { Artwork, Recipe } from './Illustrations';
import type { LevelDef, TubeDef, Move } from '../levels/LevelTypes';
import { compFromUnits, emptyComp } from '../core/Liquid';
import { mixCached } from '../colors/PigmentMixer';
import { rgbToHex } from '../colors/ColorMath';
import { nameColor } from '../colors/ColorNaming';
import { PIGMENT_COUNT } from '../colors/Pigments';

/** Exact display colour of a recipe: the same KM mix used to score the flask. */
export function recipeHex(rc: Recipe): string {
  return rgbToHex(mixCached(compFromUnits(rc)).rgb);
}

const hexCache = new Map<string, string[]>();
export function artworkHexes(art: Artwork): string[] {
  let v = hexCache.get(art.id);
  if (!v) hexCache.set(art.id, (v = art.colors.map(recipeHex)));
  return v;
}

export function artworkPigments(art: Artwork): number[] {
  const used = new Set<number>();
  for (const rc of art.colors) rc.forEach((u, p) => u > 0 && used.add(p));
  return [...used].sort((a, b) => a - b);
}

/** 1 (easy) … 5 (rich): palette size and recipe complexity. */
export function artworkDifficulty(art: Artwork): number {
  const pigs = art.colors.reduce((a, rc) => a + rc.filter((u) => u > 0).length, 0) / art.colors.length;
  return Math.max(1, Math.min(5, Math.round(art.colors.length / 2.6 + pigs * 0.4 - 0.4)));
}

/**
 * One step of an illustration: bottomless pigment dispensers (every pigment the
 * artwork uses), one mixing beaker and one flask sized to the recipe. Pouring
 * the recipe's units straight into the flask always solves it exactly.
 */
export function worldLevel(art: Artwork, colorIndex: number): LevelDef {
  const recipe = art.colors[colorIndex];
  const volume = recipe.reduce((a, b) => a + b, 0);
  const pigs = artworkPigments(art);
  const tubes: TubeDef[] = pigs.map((p) => {
    const u = new Array(PIGMENT_COUNT).fill(0);
    u[p] = 12;
    return { role: 'source', capacity: 12, contents: compFromUnits(u) };
  });
  const beaker = tubes.length;
  tubes.push({ role: 'mix', capacity: 12, contents: emptyComp() });
  const flask = tubes.length;
  tubes.push({ role: 'target', capacity: volume, contents: emptyComp(), target: 0 });
  void beaker;
  const solution: Move[] = [];
  recipe.forEach((u, p) => {
    for (let k = 0; k < u; k++) solution.push({ from: pigs.indexOf(p), to: flask });
  });
  const comp = compFromUnits(recipe);
  const mix = mixCached(comp);
  return {
    id: `w-${art.id}-${colorIndex}`,
    seed: 0,
    index: 0,
    tier: 0,
    title: art.name,
    tubes,
    targets: [{ composition: comp, hex: rgbToHex(mix.rgb), volume, name: nameColor(mix.lab) }],
    minAccuracy: 97,
    solution,
    difficulty: volume * 6,
    pigments: pigs,
  };
}
