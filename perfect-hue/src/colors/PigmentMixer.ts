import { BANDS, reflectanceToXYZ, rFromKS } from './Spectral';
import { PIGMENTS, PIGMENT_COUNT } from './Pigments';
import { RGB, Lab, xyzToLinearRgb, linearToSrgb, xyzToLab } from './ColorMath';

export interface MixResult {
  rgb: RGB; // gamma-encoded sRGB 0..1
  lab: Lab;
}

const EMPTY: MixResult = { rgb: [0, 0, 0], lab: [0, 0, 0] };

/**
 * Subtractive pigment mixing with single-constant Kubelka–Munk theory.
 * The displayed colour is always computed from the complete pigment composition
 * (never by blending previously rendered colours), so results are independent of
 * pour order and identical after save/load.
 *
 * `amounts` may be any non-negative numbers (integer micro-units in gameplay);
 * only their proportions matter.
 */
export function mixPigments(amounts: ArrayLike<number>): MixResult {
  let total = 0;
  for (let p = 0; p < PIGMENT_COUNT; p++) total += (amounts[p] ?? 0) * PIGMENTS[p].strength;
  if (total <= 0) return EMPTY;
  const r = new Float64Array(BANDS);
  for (let i = 0; i < BANDS; i++) {
    let ks = 0;
    for (let p = 0; p < PIGMENT_COUNT; p++) {
      const a = amounts[p] ?? 0;
      if (a > 0) ks += ((a * PIGMENTS[p].strength) / total) * PIGMENTS[p].ks[i];
    }
    r[i] = rFromKS(ks);
  }
  const [x, y, z] = reflectanceToXYZ(r);
  const lin = xyzToLinearRgb(x, y, z);
  // Out-of-gamut values are clipped for display; Lab is computed from the clipped
  // colour so the score always matches what the player sees.
  const rgb: RGB = [linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2])];
  const cl = [Math.min(1, Math.max(0, lin[0])), Math.min(1, Math.max(0, lin[1])), Math.min(1, Math.max(0, lin[2]))];
  const xyz = [
    0.4124564 * cl[0] + 0.3575761 * cl[1] + 0.1804375 * cl[2],
    0.2126729 * cl[0] + 0.7151522 * cl[1] + 0.072175 * cl[2],
    0.0193339 * cl[0] + 0.119192 * cl[1] + 0.9503041 * cl[2],
  ];
  return { rgb, lab: xyzToLab(xyz[0], xyz[1], xyz[2]) };
}

const cache = new Map<string, MixResult>();
/** Memoised mix keyed by the exact integer composition. */
export function mixCached(amounts: ArrayLike<number>): MixResult {
  let key = '';
  for (let p = 0; p < PIGMENT_COUNT; p++) key += (amounts[p] ?? 0) + ',';
  let hit = cache.get(key);
  if (!hit) {
    hit = mixPigments(amounts);
    if (cache.size > 20000) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}
