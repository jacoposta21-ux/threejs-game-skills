import { deltaE2000, type Lab } from './ColorMath';

/**
 * Maps CIEDE2000 ΔE to an intuitive percentage. Calibrated so that:
 *   ΔE 0.1 → 99.9 %   (indistinguishable: three stars)
 *   ΔE 1   → ~99 %    (just noticeable side-by-side)
 *   ΔE 2   → ~98 %    (two stars: very close)
 *   ΔE 5   → ~95 %    (one star: clearly similar)
 *   ΔE 10  → ~90 %, ΔE 20 → ~71 %, ΔE 40 → ~42 %   (different colours fall off quickly)
 */
export function accuracyFromDeltaE(dE: number): number {
  if (dE <= 10) return 100 * Math.exp(-dE / 100);
  return 100 * Math.exp(-0.1) * Math.exp(-(dE - 10) / 40);
}

export function accuracy(a: Lab, b: Lab): number {
  return accuracyFromDeltaE(deltaE2000(a, b));
}

export const STAR_THRESHOLDS = [95, 98, 99.9] as const;

export function starsFor(acc: number): number {
  // Small epsilon so an exact recipe rounding to 99.9 shows as three stars.
  if (acc >= STAR_THRESHOLDS[2] - 1e-9) return 3;
  if (acc >= STAR_THRESHOLDS[1]) return 2;
  if (acc >= STAR_THRESHOLDS[0]) return 1;
  return 0;
}

/** Always one decimal ("98.7%"), never rounding up into a better star band. */
export function formatAccuracy(acc: number): string {
  if (acc >= 99.95) return '100%';
  return (Math.floor(Math.max(0, acc) * 10) / 10).toFixed(1) + '%';
}
