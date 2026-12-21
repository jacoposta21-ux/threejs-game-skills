import { generateLevel } from './LevelGenerator';
import { TIERS } from './Tiers';
import { hashString } from './Rng';
import type { LevelDef } from './LevelTypes';

/**
 * Endless mode: unlimited puzzles. Difficulty ramps with the run's depth and is
 * offset by campaign progress so experienced players start further in.
 */
export function endlessLevel(runSeed: number, step: number, campaignProgress: number): LevelDef {
  const startTier = Math.min(5, Math.floor(campaignProgress / 50));
  const tierIdx = Math.min(TIERS.length - 1, startTier + Math.floor(step / 4));
  const tier = TIERS[Math.max(1, tierIdx)];
  const seed = hashString(`perfect-hue/endless/${runSeed}/${step}`);
  const lvl = generateLevel({ seed, tier, index: 0, id: `e${runSeed}-${step}`, title: `Endless ${step + 1}` });
  return lvl;
}

export function todayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Daily challenge: same puzzle for everyone on the same calendar date. */
export function dailyLevel(dateKey: string): LevelDef {
  const seed = hashString(`perfect-hue/daily/${dateKey}`);
  // Rotate through the mid/late chapters for a satisfying but fair daily puzzle.
  const tier = TIERS[4 + (seed % 4)];
  return generateLevel({ seed, tier, index: 0, id: `d${dateKey}`, title: `Daily ${dateKey}` });
}
