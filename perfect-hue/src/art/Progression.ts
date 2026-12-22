import type { ArtworkDef } from './ArtworkTypes';
import { PIGMENT_COUNT, PIGMENT_UNLOCK_ORDER } from '../colors/Pigments';

/** Saved state of one artwork. Group keys are group indices as strings. */
export interface ArtProgress {
  /** Best match (%) reached for each restored colour group. */
  groups: Record<string, number>;
  /** Unfinished mixes, per colour group (pigment units). */
  jars: Record<string, number[]>;
  /** Colour group selected when the player left. */
  current: number;
  started: string;
  /** Paint Reserve: a small amount of a mix kept aside for later colours (pigment units). */
  reserve?: number[];
  completed?: string;
}

export type ArtStatus = 'locked' | 'available' | 'in-progress' | 'restored' | 'mastered';

export const EXCELLENT = 99;
export const GREAT = 95;

/** Pigments of PIGMENT_UNLOCK_ORDER available at campaign position `order` (0-based). */
export function unlockedCount(order: number): number {
  // Six pigments from the start (white, black, cadmium yellow, ultramarine,
  // vermilion, yellow ochre): ochre is needed for the warm whites and earths of
  // the very first works. Then one new pigment every few paintings.
  const steps = [6, 9, 13, 17, 21, 25, 29, 33];
  let n = 6;
  for (const s of steps) if (order >= s) n++;
  return Math.min(PIGMENT_COUNT, n);
}

export function restoredGroups(a: ArtworkDef, p: ArtProgress | undefined): number {
  if (!p) return 0;
  return a.groups.reduce((n, _g, i) => n + (p.groups[i] !== undefined ? 1 : 0), 0);
}

/** Restoration percentage, weighted by canvas area (what the player sees come back). */
export function restoredPercent(a: ArtworkDef, p: ArtProgress | undefined): number {
  if (!p) return 0;
  let done = 0, all = 0;
  a.groups.forEach((g, i) => {
    all += g.area;
    if (p.groups[i] !== undefined) done += g.area;
  });
  if (restoredGroups(a, p) === a.groups.length) return 100;
  return all > 0 ? Math.min(99, Math.floor((done / all) * 100)) : 0;
}

export function isComplete(a: ArtworkDef, p: ArtProgress | undefined): boolean {
  return !!p && restoredGroups(a, p) === a.groups.length;
}

export function averageAccuracy(a: ArtworkDef, p: ArtProgress | undefined): number {
  if (!p) return 0;
  const v = a.groups.map((_g, i) => p.groups[i]).filter((x): x is number => x !== undefined);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
}

export function isMastered(a: ArtworkDef, p: ArtProgress | undefined): boolean {
  return isComplete(a, p) && a.groups.every((_g, i) => (p!.groups[i] ?? 0) >= EXCELLENT - 1e-9);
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
  if (isMastered(a, p)) return 'mastered';
  if (isComplete(a, p)) return 'restored';
  if (p && (restoredGroups(a, p) > 0 || Object.keys(p.jars).length > 0)) return 'in-progress';
  return a.order < completedCount(arts, all) + 2 ? 'available' : 'locked';
}

/** The work "Continue Restoration" opens: the most recent one in progress, else the next available. */
export function nextArtwork(arts: readonly ArtworkDef[], all: Record<string, ArtProgress>, lastId: string): ArtworkDef | null {
  const last = arts.find((a) => a.id === lastId);
  if (last && artStatus(last, arts, all) === 'in-progress') return last;
  const progressing = arts.find((a) => artStatus(a, arts, all) === 'in-progress');
  if (progressing) return progressing;
  return arts.find((a) => artStatus(a, arts, all) === 'available') ?? null;
}

/** Pigments the player has met so far (for the Creative Studio). */
export function unlockedPigments(arts: readonly ArtworkDef[], all: Record<string, ArtProgress>): number[] {
  let order = 0;
  for (const a of arts) if (artStatus(a, arts, all) !== 'locked') order = Math.max(order, a.order);
  return PIGMENT_UNLOCK_ORDER.slice(0, unlockedCount(order));
}

/**
 * Stars for a painting, tied to the existing criteria: none until it is complete;
 * a valid completion (every colour at or above its pass mark) earns at least one;
 * two for a 98 %+ average; three exactly when the work is Mastered (every colour 99 %+),
 * so the stars and the Mastered state can never disagree.
 */
export function paintingStars(a: ArtworkDef, p: ArtProgress | undefined): number {
  if (!isComplete(a, p)) return 0;
  if (isMastered(a, p)) return 3;
  return averageAccuracy(a, p) >= 98 - 1e-9 ? 2 : 1;
}

export function gradeFor(acc: number): string {
  if (acc >= EXCELLENT - 1e-9) return 'Excellent';
  if (acc >= GREAT) return 'Great';
  return 'Good';
}
