/** Chaos-mode challenge table (pure data, shared by the menus and the runner). */
export interface ChallengeDef {
  id: string;
  name: string;
  desc: string;
  /** Seconds on the clock. */
  time: number;
  unit: string;
  bronze: number;
  silver: number;
  gold: number;
  /** Costume unlocked by gold. */
  reward: string;
}

export type Medal = 'none' | 'bronze' | 'silver' | 'gold';

export const CHALLENGES: ChallengeDef[] = [
  { id: 'scare', name: 'Scream Machine', desc: 'Send people running: roars, boos, barks, hoses...', time: 90, unit: 'screams', bronze: 10, silver: 20, gold: 32, reward: 'golden' },
  { id: 'conga', name: 'Conga Line', desc: 'Possess Uncle Tano (Conga!) and grow the longest dance line in town.', time: 90, unit: 'dancers', bronze: 4, silver: 7, gold: 10, reward: 'zebra' },
  { id: 'crowd', name: 'Crowd Pleaser', desc: 'Draw audiences with shows, songs, dances and PA calls.', time: 90, unit: 'watchers', bronze: 15, silver: 30, gold: 45, reward: 'inferno' },
  { id: 'throws', name: 'Heavy Hitter', desc: 'Throw crates, trunks and barrels as a strong host.', time: 90, unit: 'throws', bronze: 5, silver: 10, gold: 16, reward: 'cosmic' },
  { id: 'surf', name: 'Body Surfer', desc: 'Possess as many different people as you can.', time: 90, unit: 'bodies', bronze: 6, silver: 10, gold: 15, reward: '' },
];

export function medalFor(c: ChallengeDef, score: number): Medal {
  if (score >= c.gold) return 'gold';
  if (score >= c.silver) return 'silver';
  if (score >= c.bronze) return 'bronze';
  return 'none';
}

export function todayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Same challenge for everyone on a given (UTC) day. */
export function dailyChallenge(d = new Date()): ChallengeDef {
  const k = todayKey(d);
  let h = 0;
  for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CHALLENGES[h % CHALLENGES.length];
}

export const MEDAL_COINS: Record<Medal, number> = { none: 5, bronze: 20, silver: 40, gold: 70 };
