import { PIGMENT_COUNT } from '../colors/Pigments';

/**
 * Liquid composition model.
 *
 * Volumes are integers in *micro-units*: one gameplay unit = UNIT micro-units.
 * UNIT = lcm(1..16) so a single unit can be split evenly across any tube volume
 * up to 16 units in most cases; the rest is handled with a deterministic
 * largest-remainder rule. Every transfer moves exactly UNIT micro-units in total
 * and each pigment's micro amount moves from source to destination, so total
 * volume and every pigment are conserved *exactly* (integer arithmetic) — there
 * is no floating point drift and nothing can be created by rounding.
 */
export const UNIT = 720720;
export type Composition = number[]; // length PIGMENT_COUNT, integer micro-units

export function emptyComp(): Composition {
  return new Array(PIGMENT_COUNT).fill(0);
}
export function compTotal(c: Composition): number {
  let t = 0;
  for (let i = 0; i < c.length; i++) t += c[i];
  return t;
}
export function compUnits(c: Composition): number {
  return Math.round(compTotal(c) / UNIT);
}
export function pureComp(pigment: number, units: number): Composition {
  const c = emptyComp();
  c[pigment] = units * UNIT;
  return c;
}
export function compFromUnits(units: number[]): Composition {
  const c = emptyComp();
  for (let i = 0; i < PIGMENT_COUNT; i++) c[i] = (units[i] ?? 0) * UNIT;
  return c;
}

/**
 * Micro amounts of each pigment contained in `micro` micro-units drawn from a
 * homogeneous mixture `c`. Deterministic largest-remainder apportionment with
 * ties broken by pigment index; result sums exactly to `micro` and never exceeds
 * what the source holds.
 */
export function portion(c: Composition, micro: number): Composition {
  const total = compTotal(c);
  const out = emptyComp();
  if (total <= 0 || micro <= 0) return out;
  if (micro >= total) return c.slice();
  const rems: [number, number][] = [];
  let assigned = 0;
  for (let i = 0; i < PIGMENT_COUNT; i++) {
    if (c[i] <= 0) continue;
    // c[i] * micro stays far below 2^53 (max ~1.2e7 * 1.2e7 ≈ 1.4e14).
    const prod = c[i] * micro;
    const q = Math.floor(prod / total);
    out[i] = q;
    assigned += q;
    rems.push([prod - q * total, i]);
  }
  rems.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  let left = micro - assigned;
  for (let k = 0; left > 0 && k < rems.length; k++) {
    const i = rems[k][1];
    if (out[i] < c[i]) {
      out[i] += 1;
      left--;
    }
  }
  return out;
}

export function addInto(dst: Composition, src: Composition): void {
  for (let i = 0; i < PIGMENT_COUNT; i++) dst[i] += src[i];
}
export function subInto(dst: Composition, src: Composition): void {
  for (let i = 0; i < PIGMENT_COUNT; i++) dst[i] -= src[i];
}

/** Normalised fractions (for recipes/heuristics; never used to build state). */
export function fractions(c: Composition): number[] {
  const t = compTotal(c);
  return c.map((v) => (t > 0 ? v / t : 0));
}

export function compKey(c: Composition): string {
  return c.join(',');
}
