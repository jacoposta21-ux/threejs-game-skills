import { BANDS, WAVELENGTHS, ksFromR } from './Spectral';

/** Stable pigment ids. Order is part of the save format — append only. */
export const enum P {
  Red = 0,
  Yellow = 1,
  Blue = 2,
  White = 3,
  Black = 4,
}
export const PIGMENT_COUNT = 5;

export interface PigmentDef {
  id: number;
  key: string;
  name: string;
  /** Accessibility symbol drawn on labels. */
  symbol: string;
  /** Tinting strength: how strongly a unit of this pigment pulls a mixture. */
  strength: number;
  reflectance: Float64Array;
  ks: Float64Array;
}

const sig = (x: number) => 1 / (1 + Math.exp(-x));
const gauss = (l: number, mu: number, s: number) => Math.exp(-0.5 * ((l - mu) / s) ** 2);

function curve(fn: (l: number) => number): Float64Array {
  const r = new Float64Array(BANDS);
  for (let i = 0; i < BANDS; i++) r[i] = Math.min(0.995, Math.max(0.005, fn(WAVELENGTHS[i])));
  return r;
}

function make(id: number, key: string, name: string, symbol: string, strength: number, fn: (l: number) => number): PigmentDef {
  const reflectance = curve(fn);
  const ks = new Float64Array(BANDS);
  for (let i = 0; i < BANDS; i++) ks[i] = ksFromR(reflectance[i]);
  return { id, key, name, symbol, strength, reflectance, ks };
}

/**
 * Hand-tuned reflectance spectra for an idealised artist palette. Shapes follow
 * real pigments loosely: a warm crimson-scarlet red with a faint violet lobe
 * (so red + blue reaches purple), a cadmium-like yellow, a phthalo-ish blue
 * that still reflects some green (so blue + yellow reaches green), titanium
 * white, and a near-neutral black with high tinting strength.
 */
export const PIGMENTS: readonly PigmentDef[] = [
  make(P.Red, 'red', 'Red', '●', 0.4, (l) => 0.03 + 0.92 * sig((l - 600) / 9) + 0.3 * gauss(l, 400, 20)),
  make(P.Yellow, 'yellow', 'Yellow', '▲', 1.0, (l) => 0.04 + 0.9 * sig((l - 498) / 11)),
  make(P.Blue, 'blue', 'Blue', '■', 0.36, (l) => 0.03 + 0.7 * gauss(l, 448, 42) + 0.1 * gauss(l, 515, 24) + 0.06 * sig((l - 660) / 12)),
  make(P.White, 'white', 'White', '○', 2.6, () => 0.93),
  make(P.Black, 'black', 'Black', '◆', 0.13, () => 0.035),
];

export const PIGMENT_KEYS = PIGMENTS.map((p) => p.key);
