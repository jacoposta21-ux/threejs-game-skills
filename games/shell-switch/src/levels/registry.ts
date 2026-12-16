import type { LevelDef } from './types';
import { L01 } from './L01Station';
import { LCHAOS } from './LChaos';

/** Story levels in order (map nodes follow this order). */
export const LEVELS: LevelDef[] = [L01];

/** The Chaos-mode sandbox (not a story level). */
export const CHAOS_LEVEL: LevelDef = LCHAOS;

export function levelById(id: string): LevelDef | undefined {
  if (id === CHAOS_LEVEL.id) return CHAOS_LEVEL;
  return LEVELS.find((l) => l.id === id);
}
