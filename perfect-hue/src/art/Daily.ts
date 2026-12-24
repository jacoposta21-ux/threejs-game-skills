import type { ArtworkDef } from './ArtworkTypes';
import { isComplete, type ArtProgress } from './Progression';
import { MOODS, type Mood } from './Moods';

/** The painting of the day, and the one announced for tomorrow (a promise: it is kept). */
export interface Daily {
  day: string;
  art: string;
  next: string;
}

/** Local calendar day, YYYY-MM-DD: the day changes at the player's midnight. */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function dayAfter(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + 1, 12));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  // One more round: neighbouring days must not give neighbouring numbers.
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Regions a painting of the day may have: a few minutes' work. */
const SMALL = 9;

/**
 * Same day, same pick. Any work can come up, also one the museum has not opened yet;
 * finished ones only when nothing else is left.
 */
export function pickDaily(day: string, arts: readonly ArtworkDef[], all: Record<string, ArtProgress>, except: readonly string[] = []): ArtworkDef {
  const free = arts.filter((a) => !except.includes(a.id));
  const fresh = free.filter((a) => !isComplete(a, all[a.id]));
  const small = fresh.filter((a) => a.groups.length <= SMALL);
  const from = small.length ? small : fresh.length ? fresh : free;
  return from[hash(day) % from.length];
}

/** Today's record: kept while the day lasts, renewed when it changes. */
export function dailyFor(prev: Daily | null, day: string, arts: readonly ArtworkDef[], all: Record<string, ArtProgress>, skip: readonly string[] = []): Daily {
  if (prev?.day === day) return prev;
  const promised = prev && dayAfter(prev.day) === day ? arts.find((a) => a.id === prev.next) : undefined;
  const art = promised ?? pickDaily(day, arts, all, skip);
  return { day, art: art.id, next: pickDaily(dayAfter(day), arts, all, [...skip, art.id]).id };
}

export function dailyMood(day: string): Mood {
  return MOODS[hash(`mood ${day}`) % MOODS.length];
}
