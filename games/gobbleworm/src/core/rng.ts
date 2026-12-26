let s = 1234567;
export function seedRng(v: number): void { s = v >>> 0 || 1; }
/** Seeded gameplay randomness (mulberry32). */
export function rnd(): number {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const range = (a: number, b: number): number => a + rnd() * (b - a);
export const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
