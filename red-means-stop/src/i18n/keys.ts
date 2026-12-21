/**
 * Collects every translatable English string: literal `t('…')` / `tk('…')` calls in the
 * sources plus the text fields of the game data tables. Node-only (used by the unit tests
 * and `npm run i18n:keys`); never imported by the game bundle.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../game/levels';
import { UPGRADES } from '../game/Upgrades';
import { PERSONALITIES, STATUS_QUIPS } from '../sim/Personalities';
import { VEHICLE_SPECS } from '../sim/VehicleTypes';

const CALL = /\b(?:t|tk)\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g;

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'locales') walk(p, out); } else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const unescape = (s: string) => s.replace(/\\(['"\\])/g, '$1');

export function collectKeys(srcDir: string): string[] {
  const keys = new Set<string>();
  for (const f of walk(srcDir)) {
    if (f.endsWith('keys.ts')) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(CALL)) keys.add(unescape(m[2]));
  }
  for (const l of LEVELS) [l.name, l.tagline, l.hint].forEach((s) => keys.add(s));
  for (const u of UPGRADES) [u.name, u.desc, u.effect].forEach((s) => keys.add(s));
  for (const p of Object.values(PERSONALITIES)) keys.add(p.label);
  for (const q of Object.values(STATUS_QUIPS)) q.forEach((s) => keys.add(s));
  for (const v of Object.values(VEHICLE_SPECS)) keys.add(v.label);
  return [...keys].filter((k) => /[A-Za-z]/.test(k)).sort();
}

/** Placeholder names such as {n} in a string, sorted. */
export const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
