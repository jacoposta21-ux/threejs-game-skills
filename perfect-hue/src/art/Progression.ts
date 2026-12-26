import type { ArtworkDef } from './ArtworkTypes';
import { accuracy } from '../colors/ColorAccuracy';
import { hexToRgb, rgbToLab } from '../colors/ColorMath';
import { eachZone, groupPainted, packTints, tintAt, zoneCount, zoneProgress } from './Zones';
import { PIGMENT_COUNT, PIGMENT_UNLOCK_ORDER } from '../colors/Pigments';

/** Saved state of one artwork. Group keys are group indices as strings. */
export interface ArtProgress {
  /** Best similarity (%) reached for each colour group painted so far. Information only: any value counts. */
  groups: Record<string, number>;
  /** Unfinished mixes from the earlier version of the game (pigment units): laid on the palette when the work opens. */
  jars: Record<string, number[]>;
  /** Region selected when the player left. */
  current: number;
  started: string;
  /** A mix kept aside in the earlier version (pigment units). */
  reserve?: number[];
  /**
   * The canvas on the easel: colour (hex) of every painted zone, "g" for a whole
   * colour group and "g.k" for its k-th zone (see Zones.ts). Missing in saves from
   * the earlier version, where a restored colour is the original one.
   */
  tints?: Record<string, string>;
  /** Id of the saved version the canvas on the easel belongs to, when it was opened from one. */
  version?: string;
  completed?: string;
}

export type ArtStatus = 'locked' | 'available' | 'in-progress' | 'completed';

/** Pigments of PIGMENT_UNLOCK_ORDER available at campaign position `order` (0-based). */
export function unlockedCount(order: number): number {
  // Six pigments from the start (white, black, cadmium yellow, ultramarine,
  // vermilion, yellow ochre): ochre is needed for the warm whites and earths of
  // the very first works. Then one new pigment every few paintings.
  const steps = [5, 8, 12, 16, 20, 24, 28, 32];
  let n = 6;
  for (const s of steps) if (order >= s) n++;
  return Math.min(PIGMENT_COUNT, n);
}

export function restoredGroups(a: ArtworkDef, p: ArtProgress | undefined): number {
  if (!p) return 0;
  return a.groups.reduce((n, _g, i) => n + (p.groups[i] !== undefined ? 1 : 0), 0);
}

/** Painted percentage, weighted by canvas area (what the player sees come back). */
export function restoredPercent(a: ArtworkDef, p: ArtProgress | undefined): number {
  if (!p) return 0;
  if (restoredGroups(a, p) === a.groups.length) return 100;
  return Math.min(99, Math.floor(zoneProgress(a, canvasTints(a, p)).share * 100));
}

export function isComplete(a: ArtworkDef, p: ArtProgress | undefined): boolean {
  return !!p && restoredGroups(a, p) === a.groups.length;
}

/** Colours on the easel: what the player painted, or the originals for work done in the earlier version. */
export function canvasTints(a: ArtworkDef, p: ArtProgress | undefined): Record<string, string> {
  if (!p) return {};
  if (p.tints) return p.tints;
  const out: Record<string, string> = {};
  a.groups.forEach((g, i) => {
    if (p.groups[i] !== undefined) out[String(i)] = g.original;
  });
  return out;
}

/** Every region of the canvas on the easel has a colour. */
export function canvasFull(a: ArtworkDef, tints: Record<string, string>): boolean {
  return a.groups.every((_g, i) => groupPainted(a, tints, i));
}

/** Similarity (%) of each fully painted group to the original, and the area-weighted total. Informative only. */
export function fidelityOf(a: ArtworkDef, tints: Record<string, string>): { total: number; perGroup: Record<string, number> } {
  let s = 0, t = 0;
  const perGroup: Record<string, number> = {};
  const sums = a.groups.map(() => ({ s: 0, t: 0, n: 0 }));
  eachZone(a, (g, k, area) => {
    const hex = tintAt(tints, g, k);
    if (!hex) return;
    const acc = accuracy(rgbToLab(hexToRgb(hex)), rgbToLab(hexToRgb(a.groups[g].original)));
    sums[g].s += acc * area;
    sums[g].t += area;
    sums[g].n++;
    s += acc * area;
    t += area;
  });
  // A group counts once all of its zones have paint.
  sums.forEach((x, g) => x.n === zoneCount(a, g) && (perGroup[String(g)] = Math.round((x.s / x.t) * 10) / 10));
  return { total: t > 0 ? s / t : 0, perGroup };
}

/**
 * Record the canvas. Any colour counts. While a work is not finished its progress
 * mirrors the canvas (undo included); once finished it stays finished, and the
 * best similarity reached per region is kept.
 */
export function recordCanvas(a: ArtworkDef, p: ArtProgress, tints: Record<string, string>, now = new Date().toISOString()): boolean {
  const done = isComplete(a, p);
  const sim = fidelityOf(a, tints).perGroup;
  p.tints = packTints(a, (g, k) => tintAt(tints, g, k));
  if (done) for (const [g, v] of Object.entries(sim)) p.groups[g] = Math.max(p.groups[g] ?? 0, v);
  else p.groups = sim;
  // An old unfinished mix has served once its region is painted.
  for (const g of Object.keys(tints)) delete p.jars[g.split('.')[0]];
  const first = !done && isComplete(a, p);
  if (first || (done && !p.completed)) p.completed = p.completed ?? now;
  return first;
}

export function completedCount(arts: readonly ArtworkDef[], all: Record<string, ArtProgress>): number {
  return arts.filter((a) => isComplete(a, all[a.id])).length;
}

/**
 * Unlocking: the next two works in campaign order are always open, so the
 * player can choose, and any work they have started stays open.
 */
export function artStatus(a: ArtworkDef, arts: readonly ArtworkDef[], all: Record<string, ArtProgress>): ArtStatus {
  const p = all[a.id];
  if (isComplete(a, p)) return 'completed';
  if (p && (restoredGroups(a, p) > 0 || Object.keys(p.jars).length > 0 || Object.keys(p.tints ?? {}).length > 0)) return 'in-progress';
  return a.order < completedCount(arts, all) + 2 ? 'available' : 'locked';
}

/** The work "Continue" opens: the most recent one in progress, else the next available. */
export function nextArtwork(arts: readonly ArtworkDef[], all: Record<string, ArtProgress>, lastId: string): ArtworkDef | null {
  const last = arts.find((a) => a.id === lastId);
  if (last && artStatus(last, arts, all) === 'in-progress') return last;
  const progressing = arts.find((a) => artStatus(a, arts, all) === 'in-progress');
  if (progressing) return progressing;
  return arts.find((a) => artStatus(a, arts, all) === 'available') ?? null;
}

/** Pigments the player has met so far: it is the museum's own pace that brings them, not a visiting painting of the day. */
export function unlockedPigments(arts: readonly ArtworkDef[], all: Record<string, ArtProgress>): number[] {
  const order = Math.min(arts.length - 1, completedCount(arts, all) + 1);
  return PIGMENT_UNLOCK_ORDER.slice(0, unlockedCount(order));
}

/** Tubes on the table: never more than fit comfortably under a finger. */
export const MAX_TUBES = 10;
/** The same on the smallest phones: no work needs more than eight pigments. */
export const MAX_TUBES_SMALL = 8;

/**
 * Tubes for a work: all of its own pigments, then the ones a painter always has
 * at hand (white, black and the primaries), then the other unlocked ones.
 */
export function tubesFor(a: ArtworkDef, arts: readonly ArtworkDef[], all: Record<string, ArtProgress>, max = MAX_TUBES): number[] {
  const unlocked = unlockedPigments(arts, all);
  const pick = [...new Set([...a.pigments, ...PIGMENT_UNLOCK_ORDER.slice(0, 5), ...unlocked.slice().reverse()])].slice(0, max);
  return PIGMENT_UNLOCK_ORDER.filter((p) => pick.includes(p));
}
