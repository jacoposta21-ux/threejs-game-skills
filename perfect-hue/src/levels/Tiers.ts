import { P } from '../colors/Pigments';

/** Per-chapter generation parameters. The campaign walks these in order. */
export interface TierConfig {
  id: number;
  name: string;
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
}

const RY = [P.Red, P.Yellow], YB = [P.Yellow, P.Blue], RB = [P.Red, P.Blue];
const RYB = [P.Red, P.Yellow, P.Blue];
const ALL = [P.Red, P.Yellow, P.Blue, P.White, P.Black];

export const TIERS: TierConfig[] = [
  { id: 1, name: 'First Colors', range: [1, 10], pigmentSets: [RY, YB, RB], targets: [1, 1], targetVolume: [2, 4], pigmentsPerTarget: [2, 2], mixChance: 0, sharedMixChance: 0, chainChance: 0, premix: [0, 0], slack: [3, 5], spareMixTubes: 0, mixCapacity: [12], minAccuracy: 95, targetSeparation: 0 },
  { id: 2, name: 'Proportions', range: [11, 25], pigmentSets: [RYB], targets: [1, 1], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.45, sharedMixChance: 0, chainChance: 0, premix: [0, 0], slack: [2, 3], spareMixTubes: 0, mixCapacity: [10, 12], minAccuracy: 95, targetSeparation: 0 },
  { id: 3, name: 'Shades & Tints', range: [26, 50], pigmentSets: [[P.Red, P.Yellow, P.Blue, P.White], [P.Red, P.Yellow, P.Blue, P.Black], ALL], targets: [1, 1], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.5, sharedMixChance: 0, chainChance: 0, premix: [0, 0], slack: [1, 3], spareMixTubes: 0, mixCapacity: [10, 12], minAccuracy: 95, targetSeparation: 0, requireTintShade: true },
  { id: 4, name: 'Limited Resources', range: [51, 75], pigmentSets: [ALL, RYB], targets: [1, 1], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.7, sharedMixChance: 0, chainChance: 0, premix: [0, 0], slack: [0, 1], spareMixTubes: 0, mixCapacity: [8, 10], minAccuracy: 95, targetSeparation: 0, tightSources: true },
  { id: 5, name: 'Multiple Targets', range: [76, 100], pigmentSets: [ALL, RYB], targets: [2, 3], targetVolume: [3, 5], pigmentsPerTarget: [2, 3], mixChance: 0.45, sharedMixChance: 0.35, chainChance: 0, premix: [0, 0], slack: [0, 2], spareMixTubes: 0, mixCapacity: [8, 10, 12], minAccuracy: 95, targetSeparation: 10 },
  { id: 6, name: 'Intermediate Mixtures', range: [101, 150], pigmentSets: [ALL], targets: [1, 2], targetVolume: [4, 6], pigmentsPerTarget: [2, 3], mixChance: 0.55, sharedMixChance: 0.3, chainChance: 0.2, premix: [1, 2], slack: [0, 1], spareMixTubes: 0, mixCapacity: [8, 10], minAccuracy: 95, targetSeparation: 8 },
  { id: 7, name: 'Advanced Recipes', range: [151, 200], pigmentSets: [ALL], targets: [3, 4], targetVolume: [3, 4], pigmentsPerTarget: [3, 3], mixChance: 0.3, sharedMixChance: 0.4, chainChance: 0.1, premix: [0, 1], slack: [0, 1], spareMixTubes: 0, mixCapacity: [8, 10], minAccuracy: 95, targetSeparation: 8, muted: true },
  { id: 8, name: 'Precision', range: [201, 250], pigmentSets: [ALL], targets: [2, 3], targetVolume: [4, 5], pigmentsPerTarget: [2, 3], mixChance: 0.7, sharedMixChance: 0.6, chainChance: 0.2, premix: [0, 1], slack: [0, 0], spareMixTubes: 0, mixCapacity: [8, 10], minAccuracy: 98, targetSeparation: 4, tightSources: true },
  { id: 9, name: 'Color Mastery', range: [251, 300], pigmentSets: [ALL], targets: [2, 4], targetVolume: [3, 6], pigmentsPerTarget: [2, 4], mixChance: 0.65, sharedMixChance: 0.45, chainChance: 0.35, premix: [1, 2], slack: [0, 1], spareMixTubes: 0, mixCapacity: [6, 8, 10, 12], minAccuracy: 97, targetSeparation: 6, tightSources: true },
];

export function tierFor(index: number): TierConfig {
  for (const t of TIERS) if (index >= t.range[0] && index <= t.range[1]) return t;
  return TIERS[TIERS.length - 1];
}
