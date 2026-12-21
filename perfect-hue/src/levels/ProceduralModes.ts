import { generateLevel } from './LevelGenerator';
import { TIERS, masteryVariant } from './Tiers';
import { hashString } from './Rng';
import type { LevelDef } from './LevelTypes';

/**
 * Endless mode: unlimited puzzles. Difficulty ramps with the run's depth and is
 * offset by campaign progress so experienced players start further in.
 */
export function endlessLevel(runSeed: number, step: number, campaignProgress: number): LevelDef {
  const startTier = Math.min(6, Math.floor(campaignProgress / 45));
  const tierIdx = Math.min(TIERS.length - 1, startTier + 1 + Math.floor(step / 3));
  const seed = hashString(`perfect-hue/endless/${runSeed}/${step}`);
  let tier = TIERS[tierIdx];
  if (tier.id === 12) tier = { ...tier, ...masteryVariant(seed) };
  // Rhythm: every third puzzle of a stretch is a little harder, never two hard in a row.
  const variant = step % 3 === 2 ? 'hard' : step % 3 === 0 ? 'easy' : 'medium';
  return generateLevel({ seed, tier, index: 0, id: `e${runSeed}-${step}`, title: `Endless ${step + 1}`, variant });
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
  let tier = TIERS[4 + (seed % 8)];
  if (tier.id === 12) tier = { ...tier, ...masteryVariant(seed >>> 3) };
  return generateLevel({ seed, tier, index: 0, id: `d${dateKey}`, title: `Daily ${dateKey}`, variant: 'medium' });
}
