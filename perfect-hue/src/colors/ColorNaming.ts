import { labToLch, type Lab } from './ColorMath';

const HUES: [number, string][] = [
  [8, 'Crimson'], [24, 'Red'], [34, 'Vermilion'], [62, 'Orange'], [74, 'Amber'],
  [84, 'Gold'], [100, 'Yellow'], [112, 'Lime'], [125, 'Chartreuse'], [145, 'Green'], [165, 'Emerald'],
  [190, 'Jade'], [215, 'Teal'], [235, 'Cyan'], [255, 'Azure'], [280, 'Blue'], [295, 'Indigo'],
  [310, 'Violet'], [325, 'Purple'], [340, 'Magenta'], [352, 'Rose'], [360, 'Crimson'],
];

const EARTH: [number, string][] = [
  [30, 'Rust'], [50, 'Sienna'], [70, 'Umber'], [90, 'Ochre'], [110, 'Olive'], [150, 'Moss'], [200, 'Sage'], [235, 'Slate'], [295, 'Slate Blue'], [330, 'Plum'], [360, 'Mauve'],
];

function hueName(h: number, table: [number, string][]): string {
  for (const [lim, n] of table) if (h < lim) return n;
  return table[table.length - 1][1];
}

/** Deterministic, human-friendly colour name from CIELAB. */
export function nameColor(lab: Lab): string {
  const [L, C, h] = labToLch(lab);
  if (C < 6) {
    if (L > 92) return 'Snow White';
    if (L > 80) return 'Pearl Gray';
    if (L > 62) return 'Silver Gray';
    if (L > 45) return 'Stone Gray';
    if (L > 30) return 'Charcoal';
    return 'Ink Black';
  }
  const muted = C < 28;
  if (muted && L < 70 && L > 22) {
    const base = hueName(h, EARTH);
    if (L < 36) return 'Dark ' + base;
    if (L > 56) return 'Soft ' + base;
    return base;
  }
  const base = hueName(h, HUES);
  if (L > 82) return (C < 35 ? 'Pale ' : 'Light ') + base;
  if (L > 70 && C < 45) return 'Pastel ' + base;
  if (L < 30) return 'Deep ' + base;
  if (L < 42) return 'Dark ' + base;
  if (C > 70) return 'Vivid ' + base;
  if (C < 35) return 'Dusty ' + base;
  return base;
}

export type ColorCategory = 'primary' | 'secondary' | 'warm' | 'cool' | 'pastel' | 'earth' | 'neutral' | 'dark' | 'rare';

export const CATEGORY_LABELS: Record<ColorCategory, string> = {
  primary: 'Primary', secondary: 'Secondary', warm: 'Warm', cool: 'Cool', pastel: 'Pastel', earth: 'Earth Tones', neutral: 'Neutral', dark: 'Dark', rare: 'Rare Combinations',
};

export function categorize(lab: Lab, pigmentCount: number, isPurePrimary: boolean): ColorCategory {
  const [L, C, h] = labToLch(lab);
  if (isPurePrimary) return 'primary';
  if (pigmentCount >= 4) return 'rare';
  if (C < 8) return 'neutral';
  if (L < 32) return 'dark';
  if (C < 30 && L < 70) return 'earth';
  if (L > 72 && C < 50) return 'pastel';
  if (pigmentCount === 2 && C > 45) {
    // Classic secondaries: orange, green, purple.
    if ((h > 40 && h < 75) || (h > 130 && h < 175) || (h > 290 && h < 335)) return 'secondary';
  }
  return h < 110 || h > 330 ? 'warm' : 'cool';
}
