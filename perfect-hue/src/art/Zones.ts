import type { ArtworkDef } from './ArtworkTypes';

/**
 * Zones: what one touch of the brush paints.
 *
 * The original masks say which colour group a pixel belongs to; one group can be
 * scattered over the whole picture. A zone is one connected piece of a group, so
 * a touch never colours something far away. Pieces too small to be worth a touch
 * of their own (under MIN_ZONE of the canvas) go with the nearest zone of their
 * group; a group made of small pieces only is a single zone.
 *
 * Zones are derived from the shipped masks, always in the same way: zone k of
 * group g is its k-th largest. Saved colours refer to them as "g.k" ("g" alone
 * means the whole group), so MIN_ZONE and the ordering must not change without a
 * save migration. The areas in artworks.json (tools/artworks/zones.ts) are
 * checked against this function by the unit tests.
 */
export const MIN_ZONE = 0.008;

export interface Zone {
  /** Colour group. */
  g: number;
  /** Rank inside the group, largest first. */
  k: number;
  /** Pixels. */
  n: number;
  /** Bounds of the main piece (pixels, inclusive). */
  box: [number, number, number, number];
}

export interface ZoneMap {
  /** Zone index (into `zones`) of every pixel. */
  ids: Uint8Array;
  zones: Zone[];
}

export function buildZones(labels: Uint8Array, W: number, H: number, groups: number): ZoneMap {
  const N = W * H;
  const comp = new Int32Array(N).fill(-1), stack = new Int32Array(N);
  interface Piece { id: number; g: number; n: number; first: number; box: [number, number, number, number]; into: number }
  const pieces: Piece[] = [];
  for (let i = 0; i < N; i++) {
    if (comp[i] >= 0) continue;
    const g = labels[i], id = pieces.length;
    let top = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    const visit = (j: number) => {
      if (comp[j] < 0 && labels[j] === g) {
        comp[j] = id;
        stack[top++] = j;
      }
    };
    visit(i);
    while (top) {
      const j = stack[--top], x = j % W, y = (j / W) | 0;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0) visit(j - 1);
      if (x < W - 1) visit(j + 1);
      if (y > 0) visit(j - W);
      if (y < H - 1) visit(j + W);
    }
    pieces.push({ id, g, n, first: i, box: [x0, y0, x1, y1], into: -1 });
  }
  const byGroup: Piece[][] = Array.from({ length: groups }, () => []);
  for (const p of pieces) byGroup[p.g]?.push(p);
  const zones: Zone[] = [];
  const mains: Piece[][] = byGroup.map((list, g) => {
    list.sort((a, b) => b.n - a.n || a.first - b.first);
    const big = list.filter((p) => p.n >= N * MIN_ZONE);
    const main = big.length ? big : list.slice(0, 1);
    main.forEach((p, k) => {
      p.into = zones.length;
      zones.push({ g, k, n: p.n, box: p.box });
    });
    return main;
  });
  // Small pieces join the nearest main one of their group (distance to a sparse sample of its pixels).
  const S = 12, samples = new Map<number, number[]>();
  for (let y = S >> 1; y < H; y += S) for (let x = S >> 1; x < W; x += S) {
    const p = pieces[comp[y * W + x]];
    if (p.into < 0) continue;
    const l = samples.get(p.id);
    if (l) l.push(x, y);
    else samples.set(p.id, [x, y]);
  }
  for (const p of pieces) {
    if (p.into >= 0) continue;
    const main = mains[p.g];
    let best = main[0];
    if (main.length > 1) {
      const cx = (p.box[0] + p.box[2]) / 2, cy = (p.box[1] + p.box[3]) / 2;
      let bd = Infinity;
      for (const m of main) {
        const l = samples.get(m.id) ?? [(m.box[0] + m.box[2]) / 2, (m.box[1] + m.box[3]) / 2];
        for (let i = 0; i < l.length; i += 2) {
          const d = (l[i] - cx) ** 2 + (l[i + 1] - cy) ** 2;
          if (d < bd) { bd = d; best = m; }
        }
      }
    }
    p.into = best.into;
    zones[p.into].n += p.n;
  }
  const ids = new Uint8Array(N);
  for (let i = 0; i < N; i++) ids[i] = pieces[comp[i]].into;
  return { ids, zones };
}

// ---------------------------------------------------------------- colours per zone
/** Number of zones of a group (1 when the catalogue does not say). */
export const zoneCount = (a: ArtworkDef, g: number): number => a.groups[g].zones?.length || 1;

/** Colour of zone k of group g, or undefined while it is bare. */
export const tintAt = (tints: Record<string, string>, g: number, k: number): string | undefined => tints[`${g}.${k}`] ?? tints[String(g)];

/** Visit every zone of a work: group, rank, share of the canvas. */
export function eachZone(a: ArtworkDef, f: (g: number, k: number, area: number) => void): void {
  a.groups.forEach((gr, g) => (gr.zones?.length ? gr.zones : [gr.area]).forEach((area, k) => f(g, k, area)));
}

/** Write colours the short way: one entry for a group painted in a single colour. */
export function packTints(a: ArtworkDef, at: (g: number, k: number) => string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  a.groups.forEach((_g, g) => {
    const n = zoneCount(a, g), c = Array.from({ length: n }, (_x, k) => at(g, k)?.toUpperCase());
    if (c[0] && c.every((x) => x === c[0])) out[String(g)] = c[0];
    else c.forEach((x, k) => x && (out[`${g}.${k}`] = x));
  });
  return out;
}

/** Zones without a colour of their own take the original one. */
export const fullTints = (a: ArtworkDef, tints: Record<string, string>): Record<string, string> => packTints(a, (g, k) => tintAt(tints, g, k) ?? a.groups[g].original);

/** The colours differ from the original somewhere. */
export function recoloured(a: ArtworkDef, tints: Record<string, string>): boolean {
  let diff = false;
  eachZone(a, (g, k) => {
    const c = tintAt(tints, g, k);
    if (c && c.toUpperCase() !== a.groups[g].original.toUpperCase()) diff = true;
  });
  return diff;
}

/** Share of the canvas (0–1) that has a colour, and how many zones are still bare. */
export function zoneProgress(a: ArtworkDef, tints: Record<string, string>): { share: number; left: number; total: number } {
  let done = 0, all = 0, left = 0, total = 0;
  eachZone(a, (g, k, area) => {
    all += area;
    total++;
    if (tintAt(tints, g, k)) done += area;
    else left++;
  });
  return { share: all > 0 ? done / all : 0, left, total };
}

/** Every zone of group g has a colour. */
export const groupPainted = (a: ArtworkDef, tints: Record<string, string>, g: number): boolean => Array.from({ length: zoneCount(a, g) }, (_x, k) => tintAt(tints, g, k)).every(Boolean);
