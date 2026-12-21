import type { Composition } from '../core/Liquid';

export type TubeRole = 'source' | 'mix' | 'target';

export interface TubeDef {
  role: TubeRole;
  capacity: number; // units
  contents: Composition; // initial micro-unit composition
  /** Target index when role === 'target'. */
  target?: number;
  /** Premixed source whose recipe is hidden ("mystery pigment"). */
  mystery?: boolean;
}

export interface TargetDef {
  /** Exact composition produced by the recorded solution (micro-units). */
  composition: Composition;
  hex: string;
  /** Required liquid volume in units (= target tube capacity). */
  volume: number;
  name: string;
}

export interface Move {
  from: number;
  to: number;
}

export interface LevelDef {
  id: string;
  seed: number;
  index: number; // campaign index (1-based) or 0 for generated modes
  tier: number;
  title: string;
  tubes: TubeDef[];
  targets: TargetDef[];
  /** Minimum accuracy (0..100) for a target to count as matched. */
  minAccuracy: number;
  /** A known legal solution (one-unit transfers). */
  solution: Move[];
  difficulty: number; // 0..100 estimate
  pigments: number[]; // pigments used in this level
  /** Mechanic introduced in this level (shown as a gentle tip). */
  tip?: string;
  /** Campaign mechanic shown as a small tag in the level list. */
  kind?: LevelKind;
}

export type LevelKind = 'mix' | 'proportion' | 'tone' | 'premix' | 'multi' | 'limited' | 'correct' | 'palette' | 'gradient' | 'mystery' | 'intermediate' | 'mastery' | 'relax';
