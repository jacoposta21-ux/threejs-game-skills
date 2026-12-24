import type { ArtworkDef } from './ArtworkTypes';
import { fidelityOf } from './Progression';
import { eachZone, tintAt } from './Zones';
import { hexToRgb, labToLch, rgbToLab } from '../colors/ColorMath';

/**
 * Moods: a playful reading of a finished painting's colours. They are ideas, not
 * tests: a painting always counts, whatever mood it has or has not.
 */
export interface Mood {
  id: string;
  name: string;
  /** The idea in a few words, shown as a suggestion. */
  idea: string;
  color: string;
  is(s: MoodStats): boolean;
}

export interface MoodStats {
  /** Area-weighted lightness and chroma (CIELAB). */
  L: number;
  C: number;
  /** Share of the canvas in warm and in cool colours. */
  warm: number;
  cool: number;
  /** 1 when every colour has the same hue, 0 when they cancel out. */
  oneHue: number;
  fidelity: number;
}

export const MOODS: readonly Mood[] = [
  { id: 'faithful', name: 'True to life', idea: 'colours close to the original', color: '#B08D57', is: (s) => s.fidelity >= 80 },
  { id: 'sunset', name: 'Sunset', idea: 'mostly reds, oranges and yellows', color: '#E2703A', is: (s) => s.warm >= 0.72 },
  { id: 'moonlight', name: 'Moonlight', idea: 'mostly blues and greens', color: '#3C78A8', is: (s) => s.cool >= 0.72 },
  { id: 'pastel', name: 'Pastel', idea: 'soft and light: add plenty of white', color: '#EBC4CF', is: (s) => s.L >= 70 && s.C >= 8 && s.C <= 42 },
  { id: 'carnival', name: 'Carnival', idea: 'the boldest colours, straight from the tube', color: '#D8315B', is: (s) => s.C >= 55 },
  { id: 'midnight', name: 'Midnight', idea: 'deep and dark: a touch of black everywhere', color: '#2B2D52', is: (s) => s.L <= 34 },
  { id: 'onehue', name: 'One hue', idea: 'light and dark shades of a single colour', color: '#6C9A8B', is: (s) => s.oneHue >= 0.93 && s.C >= 12 },
];

export const moodById = (id: string): Mood | undefined => MOODS.find((m) => m.id === id);

export function moodStats(a: ArtworkDef, tints: Record<string, string>): MoodStats {
  let area = 0, L = 0, C = 0, warm = 0, cool = 0, x = 0, y = 0, w = 0;
  eachZone(a, (gi, zi, share) => {
    const [l, c, h] = labToLch(rgbToLab(hexToRgb(tintAt(tints, gi, zi) ?? a.groups[gi].original)));
    area += share;
    L += l * share;
    C += c * share;
    if (c > 10) {
      if (h < 105 || h > 335) warm += share;
      else if (h > 135 && h < 315) cool += share;
    }
    // Greys have no hue to speak of; large, colourful regions speak loudest.
    const k = c * share, r = (h * Math.PI) / 180;
    x += Math.cos(r) * k;
    y += Math.sin(r) * k;
    w += k;
  });
  area ||= 1;
  return { L: L / area, C: C / area, warm: warm / area, cool: cool / area, oneHue: w > 0 ? Math.hypot(x, y) / w : 0, fidelity: fidelityOf(a, tints).total };
}

/** Moods of a finished painting (often none, sometimes several). */
export function moodsOf(a: ArtworkDef, tints: Record<string, string>): Mood[] {
  const s = moodStats(a, tints);
  return MOODS.filter((m) => m.is(s));
}

/** A mood to suggest for a work: one not found yet if there is any, else they take turns. */
export function moodIdea(order: number, found: readonly string[]): Mood {
  const open = MOODS.filter((m) => !found.includes(m.id));
  const from = open.length ? open : MOODS;
  return from[order % from.length];
}
