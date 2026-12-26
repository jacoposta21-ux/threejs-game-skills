import { MOUNTAIN_LENGTH, ZONES, ZONE_START } from './config.ts';
import { clamp, lerp, smooth } from './rng.ts';

const STEP = 4;
const TABLE_START = -240;
const TABLE_END = MOUNTAIN_LENGTH + 900;
const heights: number[] = [];

export function zoneIndexAt(d: number): number {
  for (let i = ZONES.length - 1; i > 0; i -= 1) if (d >= ZONE_START[i]) return i;
  return 0;
}

/** Blend a per-zone number across the border so the terrain never steps. */
export function zoneBlend(d: number, pick: (i: number) => number, span = 70): number {
  const i = zoneIndexAt(d);
  const toNext = ZONE_START[i] + ZONES[i].length - d;
  if (i < ZONES.length - 1 && toNext < span) return lerp(pick(i), pick(i + 1), smooth(0.5 * (1 - toNext / span)));
  const since = d - ZONE_START[i];
  if (i > 0 && since < span) return lerp(pick(i - 1), pick(i), smooth(0.5 + 0.5 * (since / span)));
  return pick(i);
}

function slopeAt(d: number): number {
  if (d > MOUNTAIN_LENGTH + 34) return 0;
  if (d > MOUNTAIN_LENGTH) return 0.16;
  return zoneBlend(d, (i) => ZONES[i].slope, 160);
}

{
  let h = -TABLE_START * ZONES[0].slope;
  for (let d = TABLE_START; d <= TABLE_END; d += STEP) {
    heights.push(h);
    h -= slopeAt(d + STEP / 2) * STEP;
  }
}

/** Height of the slope's centre line. */
export function baseHeight(d: number): number {
  const f = clamp((d - TABLE_START) / STEP, 0, heights.length - 1.001);
  const i = Math.floor(f);
  return lerp(heights[i], heights[i + 1], f - i);
}

export const SEA_LEVEL = baseHeight(MOUNTAIN_LENGTH + 26);

export function halfWidthAt(d: number): number {
  return zoneBlend(d, (i) => ZONES[i].halfWidth);
}

export function groundHeight(x: number, d: number): number {
  const w = halfWidthAt(d);
  const wild = zoneBlend(d, (i) => [1, 1, 0.75, 0.4, 0.22, 0.08][i]);
  let h = baseHeight(d);
  h += wild * (0.55 * Math.sin(x * 0.085 + d * 0.031) + 0.45 * Math.sin(d * 0.062 - x * 0.05));
  const over = Math.abs(x) - (w + 3);
  if (over > 0) {
    const bank = zoneBlend(d, (i) => [0.62, 0.58, 0.5, 0.42, 0.34, 0.2][i]);
    const k = smooth(over / 34);
    h += k * over * bank + k * (2.6 * Math.sin(d * 0.045 + x * 0.09) + 1.6 * Math.sin(d * 0.11 + x * 0.17)) * wild;
  }
  if (d > MOUNTAIN_LENGTH) h = lerp(h, baseHeight(d), smooth((d - MOUNTAIN_LENGTH) / 26));
  return h;
}

/** Distance (m) of the crossing road nearest to d, or null if this zone has none. */
export function roadNear(d: number): number | null {
  const i = zoneIndexAt(d);
  const z = ZONES[i];
  if (!z.roadEvery) return null;
  const local = d - ZONE_START[i];
  const k = Math.round((local - z.roadEvery * 0.5) / z.roadEvery);
  const at = k * z.roadEvery + z.roadEvery * 0.5;
  if (at < 20 || at > z.length - 25) return null;
  return ZONE_START[i] + at;
}
export const ROAD_HALF = 4.6;

/** Railway crossings: fixed landmarks in the town. */
export const RAIL_AT: number[] = [ZONE_START[4] + 240, ZONE_START[4] + 600];
