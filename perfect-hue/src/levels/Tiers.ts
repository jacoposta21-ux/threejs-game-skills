import { P } from '../colors/Pigments';
import type { LevelKind } from './LevelTypes';

/** Per-chapter generation parameters. The campaign walks these in order. */
export interface TierConfig {
  id: number;
  name: string;
  /** One-line description of the chapter's idea (level list). */
  note: string;
  kind: LevelKind;
  range: [number, number]; // campaign indices (inclusive)
  pigmentSets: number[][];
  targets: [number, number];
  targetVolume: [number, number];
  pigmentsPerTarget: [number, number];
  /** Probability that a target needs an intermediate mixture. */
  mixChance: number;
  sharedMixChance: number;
  chainChance: number;
  premix: [number, number];
  slack: [number, number];
  spareMixTubes: number;
  mixCapacity: number[];
  minAccuracy: number;
  /** Minimum ΔE between targets of the same level. */
  targetSeparation: number;
  /** Require white or black in at least one target. */
  requireTintShade?: boolean;
  /** Require muted results (lower chroma). */
  muted?: boolean;
  /** Source tubes are filled to capacity (no spare room). */
  tightSources?: boolean;
  /** Every target uses at least one premixed tube. */
  requirePremix?: boolean;
  /** Premixed tubes hide their recipe. */
  mystery?: boolean;
  /** The first target flask starts with part of the recipe (a mix that is off). */
  correction?: boolean;
  /** Targets form a lightness gradient of one base mixture. */
  gradient?: boolean;
  /** Targets form a coherent palette (shared base, related hues). */
  palette?: boolean;
}

const RY = [P.Red, P.Yellow], YB = [P.Yellow, P.Blue], RB = [P.Red, P.Blue];
const RYB = [P.Red, P.Yellow, P.Blue];
const RYBW = [P.Red, P.Yellow, P.Blue, P.White];
const ALL = [P.Red, P.Yellow, P.Blue, P.White, P.Black];

const base = { sharedMixChance: 0, chainChance: 0, premix: [0, 0] as [number, number], spareMixTubes: 0, targetSeparation: 0, minAccuracy: 95 };

export const TIERS: TierConfig[] = [
  { ...base, id: 1, name: 'First Colours', note: 'Two primaries make a new colour.', kind: 'mix', range: [1, 10], pigmentSets: [YB, RY, RB], targets: [1, 1], targetVolume: [2, 4], pigmentsPerTarget: [2, 2], mixChance: 0, slack: [3, 5], mixCapacity: [12] },
  { ...base, id: 2, name: 'Proportions', note: 'How much of each pigment changes the hue.', kind: 'proportion', range: [11, 25], pigmentSets: [RYB, RY, YB], targets: [1, 1], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.4, slack: [2, 3], mixCapacity: [10, 12] },
  { ...base, id: 3, name: 'Light & Saturation', note: 'White lightens and softens, black deepens.', kind: 'tone', range: [26, 50], pigmentSets: [RYBW, [P.Red, P.Yellow, P.Blue, P.Black], ALL], targets: [1, 1], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.45, slack: [1, 3], mixCapacity: [10, 12], requireTintShade: true },
  { ...base, id: 4, name: 'Premixed Pigments', note: 'Some tubes arrive already mixed. Build on them.', kind: 'premix', range: [51, 75], pigmentSets: [RYBW, RYB], targets: [1, 1], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.3, premix: [1, 2], slack: [1, 2], mixCapacity: [10, 12], requirePremix: true },
  { ...base, id: 5, name: 'Multiple Targets', note: 'Several flasks share the same pigments.', kind: 'multi', range: [76, 100], pigmentSets: [ALL, RYB, RYBW], targets: [2, 3], targetVolume: [3, 5], pigmentsPerTarget: [2, 3], mixChance: 0.4, sharedMixChance: 0.3, slack: [1, 2], mixCapacity: [8, 10, 12], targetSeparation: 10 },
  { ...base, id: 6, name: 'Limited Resources', note: 'Exactly enough pigment. Plan before you pour.', kind: 'limited', range: [101, 125], pigmentSets: [ALL, RYB, RYBW], targets: [1, 2], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.6, slack: [0, 0], mixCapacity: [8, 10], targetSeparation: 8, tightSources: true },
  { ...base, id: 7, name: 'Correcting Mixes', note: 'The flask already holds a mix that is off. Fix it.', kind: 'correct', range: [126, 150], pigmentSets: [ALL, RYBW], targets: [1, 2], targetVolume: [5, 7], pigmentsPerTarget: [2, 3], mixChance: 0.25, slack: [1, 2], mixCapacity: [10, 12], targetSeparation: 8, correction: true },
  { ...base, id: 8, name: 'Palette Reproduction', note: 'Recreate a small, related palette.', kind: 'palette', range: [151, 175], pigmentSets: [ALL, RYBW], targets: [3, 3], targetVolume: [3, 4], pigmentsPerTarget: [2, 3], mixChance: 0.35, sharedMixChance: 0.55, slack: [1, 2], mixCapacity: [8, 10, 12], targetSeparation: 9, palette: true },
  { ...base, id: 9, name: 'Gradients & Shades', note: 'One base colour, stepped lighter or darker.', kind: 'gradient', range: [176, 200], pigmentSets: [RYBW, ALL], targets: [3, 3], targetVolume: [3, 4], pigmentsPerTarget: [2, 2], mixChance: 0, slack: [1, 2], mixCapacity: [10, 12], targetSeparation: 4, gradient: true },
  { ...base, id: 10, name: 'Mystery Pigments', note: 'Unlabelled premixes: read them by colour alone.', kind: 'mystery', range: [201, 225], pigmentSets: [ALL, RYBW], targets: [1, 2], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.35, premix: [1, 2], slack: [1, 2], mixCapacity: [10, 12], targetSeparation: 8, requirePremix: true, mystery: true },
  { ...base, id: 11, name: 'Intermediate Mixes', note: 'Mix a base, then refine it in stages.', kind: 'intermediate', range: [226, 250], pigmentSets: [ALL], targets: [1, 2], targetVolume: [4, 6], pigmentsPerTarget: [3, 3], mixChance: 0.55, sharedMixChance: 0.35, chainChance: 0.35, slack: [0, 1], mixCapacity: [8, 10, 12], targetSeparation: 8, muted: true },
  { ...base, id: 12, name: 'Mastery', note: 'Everything together, at 97% precision.', kind: 'mastery', range: [251, 300], pigmentSets: [ALL], targets: [2, 3], targetVolume: [3, 6], pigmentsPerTarget: [2, 4], mixChance: 0.6, sharedMixChance: 0.45, chainChance: 0.25, premix: [0, 1], slack: [0, 1], mixCapacity: [6, 8, 10, 12], minAccuracy: 97, targetSeparation: 6 },
];

export function tierFor(index: number): TierConfig {
  for (const t of TIERS) if (index >= t.range[0] && index <= t.range[1]) return t;
  return TIERS[TIERS.length - 1];
}

/** A gentle 'relax' level: one direct, pleasant mix (used between harder levels). */
export const RELAX_TIER: TierConfig = { ...base, id: 0, name: 'Breather', note: 'A calm, simple mix.', kind: 'relax', range: [0, 0], pigmentSets: [RYBW, RYB], targets: [1, 1], targetVolume: [3, 5], pigmentsPerTarget: [2, 3], mixChance: 0, slack: [2, 3], mixCapacity: [12] };

/** Mastery cycles the special mechanics so every one returns in combination. */
export function masteryVariant(index: number): Partial<TierConfig> {
  switch (index % 5) {
    case 0: return { correction: true, kind: 'correct' };
    case 1: return { gradient: true, targets: [3, 3], pigmentsPerTarget: [2, 3], kind: 'gradient' };
    case 2: return { premix: [1, 2], requirePremix: true, mystery: true, kind: 'mystery' };
    case 3: return { palette: true, targets: [3, 3], targetSeparation: 8, kind: 'palette' };
    default: return { tightSources: true, slack: [0, 0], kind: 'limited' };
  }
}
