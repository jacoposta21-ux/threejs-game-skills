import { generateLevel } from './LevelGenerator';
import { tierFor, TIERS } from './Tiers';
import { hashString } from './Rng';
import type { LevelDef } from './LevelTypes';
import { rgbToLab, hexToRgb, type Lab } from '../colors/ColorMath';

export const CAMPAIGN_LENGTH = 300;
const CAMPAIGN_SALT = 'perfect-hue/campaign/v1/';

/** Gentle one-line tips introducing each mechanic (no mandatory tutorial). */
const TIPS: Record<number, string> = {
  1: 'Tap a tube, then tap the flask to pour one unit.',
  2: 'Hold the flask to keep pouring. Release to stop.',
  3: 'Fill the flask to the top and match the target colour.',
  5: 'Yellow and blue make green. Proportions change the hue.',
  8: 'Red and blue make purple.',
  11: 'Three primaries now. Watch the accuracy ring as you pour.',
  14: 'Some ratios need a mixing tube: mix first, then pour part of it.',
  26: 'White makes tints: lighter and softer.',
  30: 'Black makes shades. A little goes a long way!',
  51: 'Resources are limited now. Plan before you pour.',
  76: 'Several targets share the same pigments. Divide them wisely.',
  101: 'Some tubes start premixed. Reuse them in your recipes.',
  151: 'Earthy, muted colours mix three or more pigments.',
  201: 'Precision: targets are close cousins. 98% is needed.',
  251: 'Mastery: everything you have learned, together.',
};

const cache = new Map<number, LevelDef>();

export function campaignSeed(index: number): number {
  return hashString(CAMPAIGN_SALT + index);
}

/** Deterministic campaign level (1-based). Generated on demand and cached. */
export function getCampaignLevel(index: number): LevelDef {
  const hit = cache.get(index);
  if (hit) return hit;
  // Levels are generated in order so each can avoid repeating the previous levels' colours.
  const avoid: Lab[] = [];
  for (let k = Math.max(1, index - 3); k < index; k++) {
    for (const t of getCampaignLevel(k).targets) avoid.push(rgbToLab(hexToRgb(t.hex)));
  }
  const tier = tierFor(index);
  const level = generateLevel({ seed: campaignSeed(index), tier, index, id: `c${index}`, title: `Level ${index}`, avoid });
  // Hand-authored onboarding: the very first levels stay tiny and friendly.
  level.tip = TIPS[index];
  cache.set(index, level);
  return level;
}

export function chapterFor(index: number): { name: string; id: number } {
  const t = tierFor(index);
  return { name: t.name, id: t.id };
}

export const CHAPTERS = TIERS.map((t) => ({ id: t.id, name: t.name, range: t.range }));
