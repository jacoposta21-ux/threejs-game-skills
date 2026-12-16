import type { LevelDef } from './types';
import { L01 } from './L01Station';
import { L02 } from './L02Wedding';
import { L03 } from './L03Circus';
import { L04 } from './L04Museum';
import { L05 } from './L05Park';
import { L06 } from './L06Studio';
import { L07 } from './L07Stadium';
import { L08 } from './L08Market';
import { L09 } from './L09Lab';
import { L10 } from './L10CityHall';
import { LCHAOS } from './LChaos';

/** Story levels in order (map nodes follow this order). */
export const LEVELS: LevelDef[] = [L01, L02, L03, L04, L05, L06, L07, L08, L09, L10];

/** The Chaos-mode sandbox (not a story level). */
export const CHAOS_LEVEL: LevelDef = LCHAOS;

export function levelById(id: string): LevelDef | undefined {
  if (id === CHAOS_LEVEL.id) return CHAOS_LEVEL;
  return LEVELS.find((l) => l.id === id);
}
