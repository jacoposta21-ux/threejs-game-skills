import type { Save } from '../core/save';
import { ISLANDS } from './islands';
export const UPS = ['bite', 'gold', 'size', 'speed', 'time_u', 'leap_u', 'quake', 'growth'] as const;
export const CAPS = [999, 999, 12, 10, 12, 12, 10, 10];
const BASE = [60, 110, 100, 90, 120, 130, 200, 180], GROW = [1.6, 1.78, 2.5, 2.5, 2.4, 2.4, 2.7, 2.7];
/** The two uncapped upgrades get a gentler slope after level 28, or seasons 2+ would stall. */
const SOFT = 28, SLOPE = 1.4;
export const cost = (i: number, l: number): number => Math.round(i < 2 && l > SOFT ? BASE[i] * GROW[i] ** SOFT * SLOPE ** (l - SOFT) : BASE[i] * GROW[i] ** l);
export const maxed = (i: number, l: number): boolean => l >= CAPS[i];
/** Island + season multipliers. */
export const hpMul = (s: Save): number => ISLANDS[s.island].hp * 6000 ** s.season;
export const valMul = (s: Save): number => ISLANDS[s.island].val * 2600 ** s.season;
export interface Stats { bite: number; r: number; speed: number; time: number; gold: number; leap: number; cool: number; quake: number; growth: number }
export const stats = (u: number[]): Stats => ({
  bite: 15 * 1.27 ** u[0], gold: 1.16 ** u[1], r: 1.2 * (1 + 0.035 * u[2]), speed: 11 * (1 + 0.035 * u[3]), time: 36 + 2 * u[4],
  leap: 2.4 * (1 + 0.16 * u[5]), cool: 2.1 - 0.09 * u[5], quake: 1.7 + 0.2 * u[6], growth: 1 + 0.14 * u[7],
});
export const LEVELS = [35, 100, 230, 450, 800, 1300, 2000];
