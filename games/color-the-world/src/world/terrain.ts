// Deterministic heightfield for Chromatic Island: coastline, hills, Mount Prism,
// district plateaus, flattened roads, a carved river and Mirror Lake.
import { DISTRICTS, LAKE, MOUNTAIN_PEAK, RIVER_LOWER, RIVER_UPPER, ROADS, TRAILS, type RoadDef } from './layout';
import { clamp, fbm, lerp, smoothPath, smoothstep, type Vec2 } from '../util/math';

export const WORLD_HALF = 230;
const RES = 1; // metres per grid cell
const N = WORLD_HALF * 2 / RES + 1;

export interface PathProfile {
  points: Vec2[];
  heights: number[]; // road deck / water surface height per point
  width: number;
}

function coastRadius(x: number, z: number): number {
  const a = Math.atan2(z, x);
  let r = 184 + 7 * Math.sin(3 * a + 0.7) + 5 * Math.sin(5 * a + 2.1) + 3 * Math.sin(9 * a + 0.3);
  r += fbm(Math.cos(a) * 3 + 11, Math.sin(a) * 3 - 4, 3) * 9;
  // Southeastern harbor bay
  const bay = Math.atan2(150, 100);
  r -= 16 * Math.exp(-((a - bay) ** 2) / 0.02);
  // West coast cove
  const cove = Math.PI * 0.94;
  r -= 9 * Math.exp(-((a - cove) ** 2) / 0.006);
  return r;
}

function superRadius(x: number, z: number): number {
  const p = 2.6;
  return Math.pow(Math.pow(Math.abs(x), p) + Math.pow(Math.abs(z), p), 1 / p);
}

/** Distance inland from the coastline (negative in the sea). */
export function inlandDistance(x: number, z: number): number {
  return coastRadius(x, z) - superRadius(x, z);
}

function baseHeight(x: number, z: number): number {
  const inland = inlandDistance(x, z);
  let h: number;
  if (inland < 0) {
    h = Math.max(-14, inland * 0.32 - 0.6);
  } else {
    const beach = Math.min(1.6, inland * 0.11);
    const land = smoothstep(10, 55, inland);
    const hills = (fbm(x * 0.011 + 3.1, z * 0.011 - 7.4, 4) * 7 + 3) * land;
    h = beach + land * 3.2 + Math.max(0, hills);
  }
  // Mount Prism
  const mx = x - MOUNTAIN_PEAK.x;
  const mz = z - MOUNTAIN_PEAK.z;
  const g = Math.exp(-(mx * mx) / (2 * 46 * 46) - (mz * mz) / (2 * 40 * 40));
  const ridge = 1 - Math.abs(fbm(x * 0.03, z * 0.03, 3));
  h += ((MOUNTAIN_PEAK.height - 10) * g + ridge * 7 * g) * smoothstep(-8, 30, inland);
  return h;
}

function rasterizeSegments(
  pts: Vec2[],
  heights: number[] | null,
  reach: number,
  dist: Float32Array,
  hOut: Float32Array | null,
): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const minX = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach + WORLD_HALF) / RES));
    const maxX = Math.min(N - 1, Math.ceil((Math.max(a.x, b.x) + reach + WORLD_HALF) / RES));
    const minZ = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach + WORLD_HALF) / RES));
    const maxZ = Math.min(N - 1, Math.ceil((Math.max(a.z, b.z) + reach + WORLD_HALF) / RES));
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    for (let gz = minZ; gz <= maxZ; gz++) {
      const pz = gz * RES - WORLD_HALF;
      for (let gx = minX; gx <= maxX; gx++) {
        const px = gx * RES - WORLD_HALF;
        const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / len2, 0, 1);
        const d = Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
        const idx = gz * N + gx;
        if (d < dist[idx]) {
          dist[idx] = d;
          if (hOut && heights) hOut[idx] = lerp(heights[i], heights[i + 1], t);
        }
      }
    }
  }
}

export class Terrain {
  readonly heights = new Float32Array(N * N);
  readonly roadDist = new Float32Array(N * N).fill(1e9);
  readonly waterDist = new Float32Array(N * N).fill(1e9);
  readonly waterLevel = new Float32Array(N * N).fill(-100);
  readonly roads: (PathProfile & { def: RoadDef })[] = [];
  readonly rivers: PathProfile[] = [];
  lakeLevel = 0;

  constructor() {
    const h = this.heights;
    for (let gz = 0; gz < N; gz++) {
      for (let gx = 0; gx < N; gx++) {
        const x = gx * RES - WORLD_HALF;
        const z = gz * RES - WORLD_HALF;
        let v = baseHeight(x, z);
        const inland = inlandDistance(x, z);
        for (const d of DISTRICTS) {
          if (d.flatten <= 0) continue;
          const dist = Math.hypot(x - d.center.x, z - d.center.z);
          const w = (1 - smoothstep(d.radius * 0.72, d.radius * 1.12, dist)) * d.flatten * smoothstep(-2, 14, inland);
          const target = d.height + fbm(x * 0.05, z * 0.05, 2) * 0.5;
          v = lerp(v, Math.max(target, v * 0.15 + target * 0.85 - 0.0), w);
        }
        h[gz * N + gx] = v;
      }
    }

    // Roads: sample a smoothed height profile then flatten a band.
    const tmpDist = new Float32Array(N * N);
    const tmpH = new Float32Array(N * N);
    for (const def of [...ROADS, ...TRAILS]) {
      const pts = smoothPath(def.points, 2);
      const raw = pts.map((p) => this.sampleRaw(p.x, p.z));
      const win = def.kind === 'path' ? 3 : 7;
      const heights = raw.map((_, i) => {
        let s = 0;
        let c = 0;
        for (let k = -win; k <= win; k++) {
          const j = clamp(i + k, 0, raw.length - 1);
          s += raw[j];
          c++;
        }
        return Math.max(0.9, s / c);
      });
      const profile = { points: pts, heights, width: def.width, def };
      this.roads.push(profile);
      const half = def.width / 2;
      const reach = half + 6;
      tmpDist.fill(1e9);
      rasterizeSegments(pts, heights, reach, tmpDist, tmpH);
      const strength = def.kind === 'path' ? 0.7 : 1;
      for (let i = 0; i < N * N; i++) {
        const d = tmpDist[i];
        if (d > reach) continue;
        const w = (1 - smoothstep(half + 0.3, reach, d)) * strength;
        h[i] = lerp(h[i], tmpH[i] - 0.02, w);
        if (def.kind !== 'path') this.roadDist[i] = Math.min(this.roadDist[i], d - half);
        else this.roadDist[i] = Math.min(this.roadDist[i], d - half + 0.5);
      }
    }

    // Lake bowl.
    this.lakeLevel = this.sampleRaw(LAKE.x, LAKE.z) - 1.2;
    for (let gz = 0; gz < N; gz++) {
      for (let gx = 0; gx < N; gx++) {
        const x = gx * RES - WORLD_HALF;
        const z = gz * RES - WORLD_HALF;
        const d = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.15) + fbm(x * 0.1, z * 0.1, 2) * 2.5;
        if (d > LAKE.radius + 9) continue;
        const idx = gz * N + gx;
        const bowl = this.lakeLevel - 2.6 * (1 - Math.min(1, d / LAKE.radius) ** 2) - 0.3;
        const w = 1 - smoothstep(LAKE.radius - 1, LAKE.radius + 9, d);
        if (d < LAKE.radius) h[idx] = Math.min(h[idx], bowl);
        else h[idx] = lerp(h[idx], Math.max(this.lakeLevel + 0.5, Math.min(h[idx], this.lakeLevel + 0.6 + (d - LAKE.radius) * 0.5)), w);
        if (d < LAKE.radius) {
          this.waterDist[idx] = 0;
          this.waterLevel[idx] = this.lakeLevel;
        }
      }
    }

    // Rivers: monotonic water surface, carved channel.
    const carveRiver = (path: Vec2[], startLevel: number | null, endLevel: number | null, width: number) => {
      const pts = smoothPath(path, 2);
      const raw = pts.map((p) => this.sampleRaw(p.x, p.z));
      const levels: number[] = [];
      let cur = startLevel ?? raw[0] - 1;
      for (let i = 0; i < pts.length; i++) {
        cur = Math.min(cur, raw[i] - 1.1);
        levels.push(cur);
      }
      if (endLevel !== null) {
        const n = levels.length;
        for (let i = 0; i < n; i++) levels[i] = Math.max(levels[i], endLevel + (n - 1 - i) * 0.001);
      }
      // Gentle smoothing that keeps monotonic descent
      for (let i = 1; i < levels.length; i++) levels[i] = Math.min(levels[i], levels[i - 1]);
      this.rivers.push({ points: pts, heights: levels, width });
      const half = width / 2;
      const reach = half + 7;
      tmpDist.fill(1e9);
      rasterizeSegments(pts, levels, reach, tmpDist, tmpH);
      for (let i = 0; i < N * N; i++) {
        const d = tmpDist[i];
        if (d > reach) continue;
        const level = tmpH[i];
        const bed = level - 1.3 * (1 - (d / half) ** 2);
        if (d < half) {
          h[i] = Math.min(h[i], bed);
          this.waterDist[i] = Math.min(this.waterDist[i], d - half);
          this.waterLevel[i] = Math.max(this.waterLevel[i], level);
        } else {
          const bank = level + 0.25 + (d - half) * 0.55;
          h[i] = Math.min(h[i], lerp(bank, h[i], smoothstep(half, reach, d)));
          this.waterDist[i] = Math.min(this.waterDist[i], d - half);
        }
      }
    };
    carveRiver(RIVER_UPPER, null, this.lakeLevel, 5);
    carveRiver(RIVER_LOWER, this.lakeLevel, -0.4, 7);
  }

  private sampleRaw(x: number, z: number): number {
    return this.height(x, z);
  }

  height(x: number, z: number): number {
    const fx = clamp((x + WORLD_HALF) / RES, 0, N - 1.001);
    const fz = clamp((z + WORLD_HALF) / RES, 0, N - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h = this.heights;
    const i = iz * N + ix;
    return lerp(lerp(h[i], h[i + 1], tx), lerp(h[i + N], h[i + N + 1], tx), tz);
  }

  private nearestIdx(x: number, z: number): number {
    const gx = clamp(Math.round((x + WORLD_HALF) / RES), 0, N - 1);
    const gz = clamp(Math.round((z + WORLD_HALF) / RES), 0, N - 1);
    return gz * N + gx;
  }

  roadDistance(x: number, z: number): number {
    return this.roadDist[this.nearestIdx(x, z)];
  }

  waterDistance(x: number, z: number): number {
    return this.waterDist[this.nearestIdx(x, z)];
  }

  /** Is (x,z) on dry land well away from roads/water — used for placing props. */
  isBuildable(x: number, z: number, clearance = 2): boolean {
    const i = this.nearestIdx(x, z);
    return this.heights[i] > 0.6 && this.roadDist[i] > clearance && this.waterDist[i] > clearance + 1;
  }

  slope(x: number, z: number): number {
    const e = 1;
    const dx = this.height(x + e, z) - this.height(x - e, z);
    const dz = this.height(x, z + e) - this.height(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  static get gridSize(): number {
    return N;
  }
}
