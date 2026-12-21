import { generateLevel } from './LevelGenerator';
import { tierFor, TIERS, RELAX_TIER, masteryVariant, type TierConfig } from './Tiers';
import { hashString } from './Rng';
import type { LevelDef } from './LevelTypes';
import { rgbToLab, hexToRgb, type Lab } from '../colors/ColorMath';

export const CAMPAIGN_LENGTH = 300;
const CAMPAIGN_SALT = 'perfect-hue/campaign/v2/';

/** One short line introducing each mechanic the first time it appears. */
const TIPS: Record<number, string> = {
  1: 'Drag a tube onto the flask to pour, or tap one then the other.',
  2: 'Hold over the flask to keep pouring. Let go to stop.',
  3: 'Match the colour in the TARGET swatch. The bar shows how close you are.',
  5: 'Red and yellow make orange.',
  8: 'Red and blue make violet.',
  11: 'The ratio matters: 2 yellow : 1 blue is not 1 : 1.',
  14: 'Some ratios need a mixing tube: mix first, then pour part of it.',
  26: 'White makes a colour lighter and softer.',
  30: 'Black deepens a colour. A little goes a long way.',
  51: 'This tube is already mixed. Use it as an ingredient.',
  76: 'Several flasks this time. Divide your pigments wisely.',
  101: 'Exactly enough pigment. Plan before you pour.',
  126: 'The flask already holds a mix that is off. Add what is missing.',
  151: 'Reproduce a small palette: related colours, different values.',
  176: 'A gradient: the same base colour, stepped lighter or darker.',
  201: 'Unlabelled tubes: judge the mystery pigment by its colour.',
  226: 'Mix a base, then refine it in a second tube.',
  251: 'Mastery: every idea together, at 97% precision.',
};

export type Variant = 'intro' | 'easy' | 'medium' | 'hard' | 'relax';

/**
 * Difficulty rhythm inside a chapter: the first level introduces the idea gently,
 * then easy / medium / hard alternate with a calm 'relax' level every eighth.
 */
export function variantFor(index: number): Variant {
  const tier = tierFor(index);
  const p = index - tier.range[0];
  if (tier.id === 1) return index <= 3 ? 'intro' : (['easy', 'medium', 'hard'] as const)[index % 3];
  if (p === 0) return 'intro';
  if (p % 8 === 7 && tier.id >= 3) return 'relax';
  const cycle = ['easy', 'medium', 'easy', 'hard', 'medium', 'medium', 'hard'] as const;
  // Chapters also get slightly harder towards their end.
  const v = cycle[p % cycle.length];
  return p > (tier.range[1] - tier.range[0]) * 0.7 && v === 'easy' ? 'medium' : v;
}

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
  const variant = variantFor(index);
  const chapter = tierFor(index);
  let tier: TierConfig = variant === 'relax' ? RELAX_TIER : chapter;
  if (chapter.id === 12 && variant !== 'relax') tier = { ...chapter, ...masteryVariant(index) };
  const opts = { seed: campaignSeed(index), tier, index, id: `c${index}`, title: `Level ${index}`, avoid, variant: variant === 'relax' ? ('easy' as const) : variant };
  let level: LevelDef;
  try {
    level = generateLevel(opts);
  } catch {
    // Colour variety is a preference, never a reason to fail: retry without it.
    level = generateLevel({ ...opts, avoid: undefined });
  }
  if (variant === 'relax') level.minAccuracy = chapter.minAccuracy;
  // Hand-authored onboarding: the very first levels stay tiny and friendly.
  level.tip = TIPS[index];
  cache.set(index, level);
  return level;
}

export function chapterFor(index: number): { name: string; id: number } {
  const t = tierFor(index);
  return { name: t.name, id: t.id };
}

export const CHAPTERS = TIERS.map((t) => ({ id: t.id, name: t.name, note: t.note, range: t.range }));
