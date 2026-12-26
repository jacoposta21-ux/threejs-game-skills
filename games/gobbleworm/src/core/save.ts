import { loadRaw, saveRaw } from './sdk';
export interface Mission { kind: string; n: number; got: number }
export interface Save { v: 1; gold: number; stars: number; up: number[]; island: number; unlocked: number; season: number; skins: number[]; skin: number; runs: number; best: number[]; missions: Mission[]; muted: boolean; day: string; streak: number }
const KEY = 'gobbleworm-save';
export const fresh = (): Save => ({ v: 1, gold: 0, stars: 0, up: [0, 0, 0, 0, 0, 0, 0, 0], island: 0, unlocked: 0, season: 0, skins: [0], skin: 0, runs: 0, best: [0, 0, 0, 0, 0], missions: [], muted: false, day: '', streak: 0 });
export function load(): Save {
  try { const r = loadRaw(KEY); if (r) { const s = JSON.parse(r) as Save; if (s.v === 1 && Number.isFinite(s.gold)) return { ...fresh(), ...s }; } } catch { /* corrupt save: start over */ }
  return fresh();
}
export const store = (s: Save): void => saveRaw(KEY, JSON.stringify(s));
