/**
 * Spectral helpers: 31 bands from 400–700 nm (10 nm step), CIE 1931 2° colour
 * matching functions (Wyman–Sloan–Shirley analytic multi-lobe fit), the D65
 * illuminant, and Kubelka–Munk single-constant conversions.
 */
export const BANDS = 31;
export const WAVELENGTHS: readonly number[] = Array.from({ length: BANDS }, (_, i) => 400 + i * 10);

const D65 = [
  82.75, 91.49, 93.43, 86.68, 104.86, 117.01, 117.81, 114.86, 115.92, 108.81, 109.35, 107.8, 104.79,
  107.69, 104.41, 104.05, 100.0, 96.33, 95.79, 88.69, 90.01, 89.6, 87.7, 83.29, 83.7, 80.03, 80.21,
  82.28, 78.28, 69.72, 71.61,
];

function lobe(l: number, mu: number, s1: number, s2: number): number {
  const t = (l - mu) / (l < mu ? s1 : s2);
  return Math.exp(-0.5 * t * t);
}

function cmf(l: number): [number, number, number] {
  const x = 1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2);
  const y = 0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1);
  const z = 1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8);
  return [x, y, z];
}

/** Per-band weights (illuminant × CMF), normalised so a perfect reflector has Y = 1. */
export const WX = new Float64Array(BANDS);
export const WY = new Float64Array(BANDS);
export const WZ = new Float64Array(BANDS);
(() => {
  let norm = 0;
  for (let i = 0; i < BANDS; i++) {
    const [x, y, z] = cmf(WAVELENGTHS[i]);
    WX[i] = x * D65[i];
    WY[i] = y * D65[i];
    WZ[i] = z * D65[i];
    norm += WY[i];
  }
  for (let i = 0; i < BANDS; i++) {
    WX[i] /= norm;
    WY[i] /= norm;
    WZ[i] /= norm;
  }
})();

/** White point of the weighted system (for chromatic adaptation to sRGB D65). */
export const WHITE_XYZ: [number, number, number] = (() => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < BANDS; i++) { x += WX[i]; y += WY[i]; z += WZ[i]; }
  return [x, y, z];
})();

export function reflectanceToXYZ(r: ArrayLike<number>): [number, number, number] {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < BANDS; i++) {
    x += r[i] * WX[i];
    y += r[i] * WY[i];
    z += r[i] * WZ[i];
  }
  // Von Kries-style scaling so that a perfect white maps exactly to sRGB D65 white.
  return [(x / WHITE_XYZ[0]) * 0.95047, y / WHITE_XYZ[1], (z / WHITE_XYZ[2]) * 1.08883];
}

/** Kubelka–Munk absorption/scattering ratio from reflectance. */
export function ksFromR(r: number): number {
  const c = Math.min(0.999, Math.max(0.001, r));
  return ((1 - c) * (1 - c)) / (2 * c);
}

/** Reflectance from K/S (inverse KM, infinite optical thickness). */
export function rFromKS(ks: number): number {
  return 1 + ks - Math.sqrt(ks * ks + 2 * ks);
}
