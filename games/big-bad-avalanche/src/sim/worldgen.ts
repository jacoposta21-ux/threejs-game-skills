import { CHUNK, MOUNTAIN_LENGTH, PROPS, ZONES, ZONE_START } from './config.ts';
import type { PropId } from './config.ts';
import { halfWidthAt, RAIL_AT, ROAD_HALF, roadNear, zoneIndexAt } from './terrain.ts';
import { clamp, createRng, hashSeed } from './rng.ts';
import type { Rng } from './rng.ts';



export interface Ent {
  id: number;
  type: PropId;
  x: number;
  d: number;
  rot: number;
  scale: number;
  /** Size needed, in this mountain's "visual" units. */
  req: number;
  rad: number;
  coins: number;
  mass: number;
  /** 0 idle, 1 eaten, 2 bonked */
  state: number;
  vx: number;
  vd: number;
  /** Per-entity phase for movement. */
  t: number;
  zone: number;
  awake: boolean;
}

let nextId = 1;

function make(type: PropId, x: number, d: number, rng: Rng, zone: number, scale = 0.9 + rng() * 0.2): Ent {
  const def = PROPS[type];
  return {
    id: nextId++, type, x, d, rot: rng() * Math.PI * 2, scale, req: def.req, rad: def.rad * scale, coins: def.coins, mass: 0,
    state: 0, vx: 0, vd: 0, t: rng() * 10, zone, awake: false,
  };
}

const BIG_FIRST = (a: PropId, b: PropId): number => PROPS[b].rad - PROPS[a].rad;

export interface GenOptions { seed: number; tutorial: boolean; foodMass: number }

/** Everything in one 40 m slice of mountain. Pure function of (seed, chunk). */
export function generateChunk(c: number, opt: GenOptions): Ent[] {
  const out: Ent[] = [];
  const d0 = c * CHUNK;
  const mid = d0 + CHUNK / 2;
  if (mid > MOUNTAIN_LENGTH + 5 || d0 < 0) return out;
  const zi = zoneIndexAt(mid);
  const z = ZONES[zi];
  const rng = createRng(hashSeed(opt.seed, c, 77));
  const wallD = ZONE_START[zi] + z.length - 4;
  const safe = d0 < 30;

  const free = (x: number, d: number, r: number): boolean => {
    if (Math.abs(d - wallD) < r + 6) return false;
    for (const o of out) {
      const dx = o.x - x;
      const dd = o.d - d;
      const m = o.rad + r + 0.7;
      if (dx * dx + dd * dd < m * m) return false;
    }
    return true;
  };
  const offRoad = (d: number, r: number): boolean => {
    const road = roadNear(d);
    if (road !== null && Math.abs(d - road) < ROAD_HALF + r + 0.8) return false;
    for (const rail of RAIL_AT) if (Math.abs(d - rail) < 4.5 + r) return false;
    return true;
  };
  const place = (type: PropId, tries = 9, cx?: number, cd?: number, spread = 6): Ent | null => {
    const r = PROPS[type].rad;
    for (let i = 0; i < tries; i += 1) {
      const d = cd === undefined ? d0 + rng() * CHUNK : cd + (rng() - 0.5) * 2 * spread;
      const w = halfWidthAt(d) - r - 0.5;
      const x = cx === undefined ? (rng() * 2 - 1) * w : clamp(cx + (rng() - 0.5) * 2 * spread, -w, w);
      if (d < d0 || d >= d0 + CHUNK || d < 14) continue;
      if (!offRoad(d, r) || !free(x, d, r)) continue;
      const e = make(type, x, d, rng, zi);
      out.push(e);
      return e;
    }
    return null;
  };

  // Walls and railways are landmarks, placed first.
  if (wallD >= d0 && wallD < d0 + CHUNK) {
    const w = make('wall', 0, wallD, rng, zi, 1);
    w.req = z.wallReq;
    w.coins = z.wallCoins;
    w.rad = 1.6;
    w.rot = 0;
    out.push(w);
  }
  for (const rail of RAIL_AT) {
    if (rail < d0 || rail >= d0 + CHUNK) continue;
    const dir = rng() < 0.5 ? 1 : -1;
    for (let i = 0; i < 6; i += 1) {
      const t = make('train', -dir * (z.halfWidth + 34 + i * 7.6), rail, rng, zi, 1);
      t.rot = dir > 0 ? 0 : Math.PI;
      t.vx = dir * 24;
      t.t = i;
      out.push(t);
    }
  }

  const types = (Object.keys(z.spawn) as PropId[]).sort(BIG_FIRST);
  const columns = zi >= 3;
  const road = roadNear(mid);

  // Tree clusters read as groves instead of noise.
  const groves: [number, number][] = [];
  for (let g = 0; g < 3; g += 1) groves.push([(rng() * 2 - 1) * (z.halfWidth - 6), d0 + rng() * CHUNK]);

  // Drift lines before scenery: they are the guide rail of every run.
  const lines = Math.floor(z.driftLines + rng()) + (safe ? 1 : 0);
  const step = 5.6 + zi * 0.9;
  for (let l = 0; l < lines; l += 1) {
    const amp = 2 + rng() * (3 + zi * 1.6);
    const ph = rng() * 6.28;
    const span = safe || (opt.tutorial && d0 < 200) ? 7 : z.halfWidth - 5;
    const lx = (rng() * 2 - 1) * span;
    const n = 4 + Math.floor(rng() * 3);
    let d = d0 + rng() * 10 + (safe ? 12 : 0);
    for (let i = 0; i < n; i += 1, d += step) {
      if (d >= d0 + CHUNK) break;
      const x = clamp(lx + Math.sin(ph + d * 0.09) * amp, -z.halfWidth + 3, z.halfWidth - 3);
      const s = (0.8 + rng() * 0.5) * (1 + zi * 0.28);
      if (!offRoad(d, 1) || !free(x, d, 1.2 * s)) continue;
      const e = make('drift', x, d, rng, zi, s);
      e.mass = z.driftMass * (s / (1 + zi * 0.28)) ** 2;
      out.push(e);
    }
  }

  for (const type of types) {
    const def = PROPS[type];
    let avg = z.spawn[type] ?? 0;
    if (safe && def.req > 2) avg = 0;
    if (opt.tutorial && d0 < 160 && (def.kind === 'rock' || type === 'freeze')) avg *= d0 < 80 ? 0 : 0.5;
    const n = Math.floor(avg + rng());
    for (let i = 0; i < n; i += 1) {
      if (type === 'car' || type === 'truck' || type === 'bus' || type === 'taxi') {
        if (road === null || road < d0 || road >= d0 + CHUNK) continue;
        const dir = rng() < 0.5 ? 1 : -1;
        const e = make(type, (rng() * 2 - 1) * z.halfWidth, road + dir * 2.1, rng, zi, 1);
        e.vx = dir * (7 + rng() * 5);
        e.rot = dir > 0 ? 0 : Math.PI;
        if (free(e.x, e.d, e.rad)) out.push(e);
        continue;
      }
      if (type === 'lamp') {
        if (road === null || road < d0 || road >= d0 + CHUNK) continue;
        const e = make(type, (rng() * 2 - 1) * z.halfWidth, road + (rng() < 0.5 ? 1 : -1) * (ROAD_HALF + 0.9), rng, zi, 1);
        e.rot = e.d > road ? Math.PI : 0;
        if (free(e.x, e.d, 0.5)) out.push(e);
        continue;
      }
      if (columns && def.kind === 'building' && rng() < 0.8) {
        // Street grid: buildings line up in columns and face the road.
        const pitch = zi === 5 ? 15.5 : zi === 4 ? 14.5 : 12.5;
        const slots = Math.floor((z.halfWidth - def.rad) / pitch);
        let done = false;
        for (let k = 0; k < 6 && !done; k += 1) {
          const x = (Math.floor(rng() * (slots * 2 + 1)) - slots) * pitch + (rng() - 0.5) * 1.6;
          const d = d0 + def.rad + rng() * (CHUNK - def.rad * 2);
          if (Math.abs(x) > z.halfWidth - def.rad || !offRoad(d, def.rad) || !free(x, d, def.rad)) continue;
          const e = make(type, x, d, rng, zi, 0.95 + rng() * 0.1);
          e.rot = road !== null && d > road ? Math.PI : 0;
          out.push(e);
          done = true;
        }
        continue;
      }
      let e: Ent | null;
      if (def.kind === 'nature' && rng() < 0.65) {
        const g = groves[Math.floor(rng() * groves.length)];
        e = place(type, 6, g[0], g[1], 8);
      } else e = place(type);
      if (!e) continue;
      if (def.move === 'ski') {
        e.vd = type === 'golden' ? 9 : 4.5 + rng() * 3;
        e.rot = 0;
      } else if (def.kind === 'building' || type === 'pylon' || type === 'billboard' || type === 'kiosk') {
        e.rot = (rng() - 0.5) * 0.5;
      }
      if (type === 'cornice') e.mass = z.driftMass * 6.5;
    }
  }

  for (const e of out) if (e.coins > 0 && e.type !== 'wall') e.mass = opt.foodMass * e.req * e.req * e.scale;
  return out;
}
