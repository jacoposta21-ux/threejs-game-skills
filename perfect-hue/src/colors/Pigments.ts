import { BANDS, WAVELENGTHS, ksFromR } from './Spectral';

/**
 * Stable pigment ids. Order is part of the save format and of the artwork
 * manifest recipes — append only.
 */
export const enum P {
  TitaniumWhite = 0,
  IvoryBlack = 1,
  CadmiumYellow = 2,
  Vermilion = 3,
  Ultramarine = 4,
  YellowOchre = 5,
  BurntSienna = 6,
  Crimson = 7,
  PrussianBlue = 8,
  RawUmber = 9,
  Viridian = 10,
  CeruleanBlue = 11,
  EmeraldGreen = 12,
  Violet = 13,
}
export const PIGMENT_COUNT = 14;

export interface PigmentDef {
  id: number;
  key: string;
  name: string;
  /** One word, for the tube. */
  short: string;
  /** Short text label shown on the dispenser (never colour-only). */
  symbol: string;
  /** Tinting strength: how strongly a unit of this pigment pulls a mixture. */
  strength: number;
  /** One-line, non-historical description of how it behaves in this game. */
  note: string;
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

const SHORT: Record<string, string> = { 'titanium-white': 'White', 'ivory-black': 'Black', 'cadmium-yellow': 'Yellow', 'vermilion': 'Red', 'ultramarine': 'Blue', 'yellow-ochre': 'Ochre', 'burnt-sienna': 'Sienna', 'crimson': 'Crimson', 'prussian-blue': 'Prussian', 'raw-umber': 'Umber', 'viridian': 'Viridian', 'cerulean-blue': 'Cerulean', 'emerald-green': 'Green', 'violet': 'Violet' };

function make(id: number, key: string, name: string, symbol: string, strength: number, note: string, fn: (l: number) => number): PigmentDef {
  const reflectance = curve(fn);
  const ks = new Float64Array(BANDS);
  for (let i = 0; i < BANDS; i++) ks[i] = ksFromR(reflectance[i]);
  return { id, key, name, short: SHORT[key] ?? name, symbol, strength, note, reflectance, ks };
}

/**
 * Idealised reflectance spectra for a classic oil palette. The curves are
 * hand-tuned approximations of each pigment family's look (not measured data):
 * what matters for play is that every pigment behaves consistently under the
 * single-constant Kubelka–Munk mixer — blue + yellow gives green, white lifts
 * and cools, black and umber darken, earths desaturate.
 */
export const PIGMENTS: readonly PigmentDef[] = [
  make(P.TitaniumWhite, 'titanium-white', 'Titanium White', 'TW', 2.4, 'Opaque white. Lightens everything it touches.', (l) => 0.9 - 0.06 * gauss(l, 400, 18)),
  make(P.IvoryBlack, 'ivory-black', 'Ivory Black', 'IB', 0.2, 'Deep, slightly warm black. A little goes a long way.', (l) => 0.006 + 0.004 * sig((l - 600) / 40)),
  make(P.CadmiumYellow, 'cadmium-yellow', 'Cadmium Yellow', 'CY', 1.0, 'Bright, warm yellow.', (l) => 0.05 + 0.88 * sig((l - 503) / 10)),
  make(P.Vermilion, 'vermilion', 'Vermilion', 'Vm', 0.6, 'Warm orange-red.', (l) => 0.05 + 0.86 * sig((l - 590) / 8)),
  make(P.Ultramarine, 'ultramarine', 'Ultramarine Blue', 'UB', 0.32, 'Deep blue leaning violet.', (l) => 0.035 + 0.6 * gauss(l, 452, 30) + 0.07 * gauss(l, 510, 22) + 0.16 * sig((l - 672) / 12)),
  make(P.YellowOchre, 'yellow-ochre', 'Yellow Ochre', 'YO', 0.8, 'Soft earth yellow. Muted and warm.', (l) => 0.07 + 0.2 * sig((l - 500) / 18) + 0.36 * sig((l - 570) / 18)),
  make(P.BurntSienna, 'burnt-sienna', 'Burnt Sienna', 'BS', 0.5, 'Reddish earth brown.', (l) => 0.05 + 0.04 * sig((l - 520) / 25) + 0.42 * sig((l - 605) / 18)),
  make(P.Crimson, 'crimson', 'Crimson', 'Cr', 0.34, 'Cool, deep red leaning towards rose.', (l) => 0.04 + 0.72 * sig((l - 612) / 11) + 0.2 * gauss(l, 410, 24)),
  make(P.PrussianBlue, 'prussian-blue', 'Prussian Blue', 'PB', 0.2, 'Very strong, dark greenish blue.', (l) => 0.02 + 0.13 * gauss(l, 468, 36) + 0.03 * gauss(l, 530, 28)),
  make(P.RawUmber, 'raw-umber', 'Raw Umber', 'RU', 0.42, 'Cool, dark earth brown.', (l) => 0.05 + 0.06 * sig((l - 520) / 30) + 0.1 * sig((l - 600) / 30)),
  make(P.Viridian, 'viridian', 'Viridian', 'Vi', 0.42, 'Cool, transparent blue-green.', (l) => 0.04 + 0.44 * gauss(l, 505, 34)),
  make(P.CeruleanBlue, 'cerulean-blue', 'Cerulean Blue', 'CB', 0.9, 'Light, opaque sky blue.', (l) => 0.07 + 0.5 * gauss(l, 462, 45) + 0.05 * gauss(l, 530, 30) + 0.05 * sig((l - 650) / 20)),
  make(P.EmeraldGreen, 'emerald-green', 'Emerald Green', 'EG', 0.7, 'Bright, clean green.', (l) => 0.05 + 0.62 * gauss(l, 522, 36)),
  make(P.Violet, 'violet', 'Violet', 'Vt', 0.4, 'Muted purple between red and blue.', (l) => 0.045 + 0.42 * gauss(l, 425, 32) + 0.3 * sig((l - 648) / 14)),
];

export const PIGMENT_KEYS = PIGMENTS.map((p) => p.key);

/**
 * Order in which pigments become available across the museum campaign. The
 * first artwork starts with the four basics; each later stage adds one.
 */
export const PIGMENT_UNLOCK_ORDER: readonly number[] = [
  P.TitaniumWhite, P.IvoryBlack, P.CadmiumYellow, P.Ultramarine,
  P.Vermilion, P.YellowOchre, P.BurntSienna, P.Crimson, P.PrussianBlue,
  P.RawUmber, P.Viridian, P.CeruleanBlue, P.EmeraldGreen, P.Violet,
];
