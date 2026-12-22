import data from '../data/artworks.json';
import type { ArtworkDB, ArtworkDef } from './ArtworkTypes';
import { DISPENSER_UNITS, JAR_CAPACITY } from './ArtworkTypes';
import { compFromUnits, emptyComp } from '../core/Liquid';
import { mixCached } from '../colors/PigmentMixer';
import { hexToRgb, rgbToLab, type Lab } from '../colors/ColorMath';
import { nameColor } from '../colors/ColorNaming';
import { PIGMENT_COUNT } from '../colors/Pigments';
import type { LevelDef, TubeDef } from '../levels/LevelTypes';

export const DB = data as unknown as ArtworkDB;
export const ARTWORKS: readonly ArtworkDef[] = [...DB.artworks].sort((a, b) => a.order - b.order);
export const HALLS: readonly string[] = DB.halls;

const byId = new Map(ARTWORKS.map((a) => [a.id, a]));
export function artworkById(id: string): ArtworkDef | undefined {
  return byId.get(id);
}

/** Asset URLs are relative to the page so the build works from any folder (CrazyGames, file://). */
export function artUrl(a: ArtworkDef, file: 'image.webp' | 'thumb.webp' | 'labels.png'): string {
  return `${import.meta.env.BASE_URL}art/${a.id}/${file}`;
}

export function recipeUnits(recipe: Record<string, number>): number[] {
  const u = new Array(PIGMENT_COUNT).fill(0);
  for (const [k, v] of Object.entries(recipe)) u[+k] = v;
  return u;
}

/** Exact target composition (micro-units) for a group: the recorded recipe. */
export function groupTargetLab(a: ArtworkDef, g: number): Lab {
  return mixCached(compFromUnits(recipeUnits(a.groups[g].recipe))).lab;
}

export function groupName(a: ArtworkDef, g: number): string {
  return nameColor(rgbToLab(hexToRgb(a.groups[g].target)));
}

/**
 * One mixing session: a bottomless dispenser per pigment the restorer brings,
 * then the mixing jar. In restore mode the jar is scored against the group's
 * target (volume 1, so any amount counts — only proportions matter).
 */
export function mixingLevel(a: ArtworkDef | null, group: number | null, pigments: readonly number[], jarUnits?: number[]): LevelDef {
  const tubes: TubeDef[] = pigments.map((p) => {
    const u = new Array(PIGMENT_COUNT).fill(0);
    u[p] = DISPENSER_UNITS;
    return { role: 'source', capacity: DISPENSER_UNITS, contents: compFromUnits(u) };
  });
  const jar = jarUnits ? compFromUnits(jarUnits) : emptyComp();
  const scored = a !== null && group !== null;
  tubes.push({ role: scored ? 'target' : 'mix', capacity: JAR_CAPACITY, contents: jar, target: scored ? 0 : undefined });
  const targets = scored
    ? [{ composition: compFromUnits(recipeUnits(a!.groups[group!].recipe)), hex: a!.groups[group!].target, volume: 1, name: groupName(a!, group!) }]
    : [];
  return {
    id: scored ? `${a!.id}#${group}` : 'studio',
    seed: 0,
    index: 0,
    tier: 0,
    title: a?.title ?? 'Studio',
    tubes,
    targets,
    minAccuracy: a?.pass ?? 0,
    solution: [],
    difficulty: 0,
    pigments: [...pigments],
  };
}
