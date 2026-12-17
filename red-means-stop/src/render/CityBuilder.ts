import * as THREE from 'three';
import { OPPOSITE, Rng, SIDES, SIDE_DIR, offsetPolyline, sampleArc, type Side } from '../core/math';
import type { LevelDef } from '../game/levels';
import { CROSSWALK_W, LANE_W, SIDEWALK_W, type Edge, type Junction, type Network, type Road } from '../sim/Network';
import { MeshBuilder } from './MeshBuilder';
import type { CityMaterials } from './Materials';
import { THEMES, type BuildingKind, type Theme } from './Themes';

const Y_ROAD = 0.03;
const Y_MARK = 0.045;
const Y_WALK = 0.16;

export interface CityBuild {
  group: THREE.Group;
  slab: { minX: number; maxX: number; minZ: number; maxZ: number };
  lamps: { x: number; y: number; z: number }[];
  chimneys: { x: number; y: number; z: number }[];
  obstacles: { x: number; z: number; w: number; d: number; ry: number; h: number }[];
  roadMask: THREE.CanvasTexture;
  theme: Theme;
  dispose(): void;
}

class Grid {
  data: Uint8Array;
  w: number;
  h: number;
  constructor(public x0: number, public z0: number, x1: number, z1: number, public cell = 1) {
    this.w = Math.ceil((x1 - x0) / cell);
    this.h = Math.ceil((z1 - z0) / cell);
    this.data = new Uint8Array(this.w * this.h);
  }
  idx(x: number, z: number) {
    const i = Math.floor((x - this.x0) / this.cell), k = Math.floor((z - this.z0) / this.cell);
    if (i < 0 || k < 0 || i >= this.w || k >= this.h) return -1;
    return k * this.w + i;
  }
  disc(x: number, z: number, r: number, v = 1) {
    for (let dz = -r; dz <= r; dz += this.cell * 0.7) for (let dx = -r; dx <= r; dx += this.cell * 0.7) {
      if (dx * dx + dz * dz > r * r) continue;
      const i = this.idx(x + dx, z + dz);
      if (i >= 0) this.data[i] = Math.max(this.data[i], v);
    }
  }
  /** Iterate points covering a rotated rect. */
  private each(cx: number, cz: number, w: number, d: number, ry: number, pad: number, f: (i: number) => boolean | void) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const hw = w / 2 + pad, hd = d / 2 + pad;
    const st = this.cell * 0.6;
    for (let lz = -hd; lz <= hd + 1e-6; lz += st) for (let lx = -hw; lx <= hw + 1e-6; lx += st) {
      const x = cx + lx * c + lz * s, z = cz - lx * s + lz * c;
      const i = this.idx(x, z);
      if (f(i) === false) return false;
    }
    return true;
  }
  free(cx: number, cz: number, w: number, d: number, ry: number, pad = 0.3): boolean {
    return !!this.each(cx, cz, w, d, ry, pad, (i) => (i < 0 || this.data[i] ? false : true));
  }
  mark(cx: number, cz: number, w: number, d: number, ry: number, pad = 0.3, v = 2) {
    this.each(cx, cz, w, d, ry, pad, (i) => { if (i >= 0) this.data[i] = Math.max(this.data[i], v); });
  }
  at(x: number, z: number) {
    const i = this.idx(x, z);
    return i < 0 ? 255 : this.data[i];
  }
}

/** Polyline slice between arc lengths s0..s1. */
function slice(pts: number[], s0: number, s1: number): number[] {
  const out: number[] = [];
  let acc = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
    const L = Math.hypot(bx - ax, bz - az);
    const e = acc + L;
    if (e >= s0 && acc <= s1 && L > 1e-6) {
      const t0 = Math.max(0, (s0 - acc) / L), t1 = Math.min(1, (s1 - acc) / L);
      if (!out.length) out.push(ax + (bx - ax) * t0, az + (bz - az) * t0);
      out.push(ax + (bx - ax) * t1, az + (bz - az) * t1);
    }
    acc = e;
    if (acc > s1) break;
  }
  return out;
}

function plen(pts: number[]): number {
  let L = 0;
  for (let i = 2; i < pts.length; i += 2) L += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return L;
}

function pointAt(pts: number[], s: number): { x: number; z: number; dx: number; dz: number } {
  let acc = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
    const L = Math.hypot(bx - ax, bz - az);
    if (acc + L >= s || i === n - 2) {
      const t = L > 0 ? Math.min(1, Math.max(0, (s - acc) / L)) : 0;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / (L || 1), dz: (bz - az) / (L || 1) };
    }
    acc += L;
  }
  return { x: pts[0], z: pts[1], dx: 1, dz: 0 };
}

function worldUV(b: MeshBuilder, scale: number) {
  for (let i = 0, k = 0; i < b.pos.length; i += 3, k += 2) {
    b.uv[k] = b.pos[i] * scale;
    b.uv[k + 1] = b.pos[i + 2] * scale;
  }
}

const icoCache = new Map<number, THREE.BufferGeometry>();
function ico(detail: number) {
  let g = icoCache.get(detail);
  if (!g) { g = new THREE.IcosahedronGeometry(1, detail); icoCache.set(detail, g); }
  return g;
}
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Builds the static miniature city for a level. Everything static lands in ~7 merged meshes. */
export function buildCity(net: Network, level: LevelDef, mats: CityMaterials): CityBuild {
  const theme = THEMES[level.theme];
  const rng = new Rng(level.id * 977 + 13);
  const tall = level.tall ?? 1;
  const density = level.buildingDensity ?? 0.8;
  const b = net.bounds;
  const M = 3;
  const slab = { minX: b.minX - M, maxX: b.maxX + M, minZ: b.minZ - M, maxZ: b.maxZ + M };
  const grid = new Grid(slab.minX, slab.minZ, slab.maxX, slab.maxZ, 1);

  const G = new MeshBuilder(); // ground
  const R = new MeshBuilder(); // asphalt
  const K = new MeshBuilder(); // markings
  const W = new MeshBuilder(); // sidewalks & curbs
  const B = new MeshBuilder(); // buildings (facade shader)
  const P = new MeshBuilder(); // props
  const L = new MeshBuilder(); // glow sprites (night)
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const lamps: CityBuild['lamps'] = [];
  const chimneys: CityBuild['chimneys'] = [];
  const obstacles: CityBuild['obstacles'] = [];

  // ------------------------------------------------------------------ road-extended centers
  const centers = new Map<Road, number[]>();
  for (const road of net.roads) {
    let c = road.center.slice();
    const ext = 3.5;
    if (road.a.kind === 'edge') {
      const [dx, dz] = SIDE_DIR[road.def.as];
      c = [road.a.x - dx * ext, road.a.z - dz * ext, ...c];
    }
    if (road.b.kind === 'edge') {
      const [dx, dz] = SIDE_DIR[road.def.bs];
      c = [...c, road.b.x - dx * ext, road.b.z - dz * ext];
    }
    centers.set(road, c);
  }

  // ------------------------------------------------------------------ occupancy
  for (const road of net.roads) {
    const c = centers.get(road)!;
    const r = road.halfWidth + (road.def.noSidewalk ? 2.2 : SIDEWALK_W + 0.4);
    const len = plen(c);
    for (let s = 0; s <= len; s += 0.7) { const p = pointAt(c, s); grid.disc(p.x, p.z, r, 1); }
  }
  for (const j of net.junctions.values()) {
    if (j.kind === 'edge') continue;
    const r = j.kind === 'roundabout' ? j.mouth + SIDEWALK_W : j.mouth + SIDEWALK_W * 0.9;
    if (j.kind === 'roundabout') grid.disc(j.x, j.z, r, 1);
    else grid.mark(j.x, j.z, r * 2, r * 2, 0, 0, 1);
  }

  // ------------------------------------------------------------------ ground slab (diorama)
  {
    G.color(theme.ground);
    G.flatRect((slab.minX + slab.maxX) / 2, (slab.minZ + slab.maxZ) / 2, slab.maxX - slab.minX, slab.maxZ - slab.minZ, 0);
    const edges: [number, number, number, number][] = [
      [slab.minX, slab.maxZ, slab.maxX, slab.maxZ], [slab.maxX, slab.maxZ, slab.maxX, slab.minZ],
      [slab.maxX, slab.minZ, slab.minX, slab.minZ], [slab.minX, slab.minZ, slab.minX, slab.maxZ],
    ];
    const layers: [number, number, string][] = [[0, -0.35, theme.ground], [-0.35, -2.0, theme.soil], [-2.0, -2.6, '#4a3b30']];
    for (const [y0, y1, col] of layers) {
      G.color(col, y0 === 0 ? 0.8 : 1);
      for (const [ax, az, bx, bz] of edges) G.quad([ax, y1, az], [bx, y1, bz], [bx, y0, bz], [ax, y0, az], undefined, [0.85, 0.85, 1, 1]);
    }
    // soft lawn variation patches
    for (let i = 0; i < 40; i++) {
      const x = rng.range(slab.minX + 5, slab.maxX - 5), z = rng.range(slab.minZ + 5, slab.maxZ - 5);
      if (grid.at(x, z) !== 0) continue;
      G.color(rng.chance(0.5) ? theme.groundAlt : theme.ground, rng.range(0.95, 1.05));
      const pts = sampleArc(x, z, rng.range(4, 10), 0, Math.PI * 2, 2.5);
      pts.length -= 2;
      G.polygon(pts, 0.004);
    }
  }

  // ------------------------------------------------------------------ roads
  const asphaltColor = theme.asphalt;
  for (const road of net.roads) {
    const c = centers.get(road)!;
    const hw = road.halfWidth;
    const hwy = road.def.style === 'highway' || road.def.noSidewalk;
    R.color(asphaltColor);
    R.ribbon(c, -hw - (hwy ? 0.9 : 0.15), hw + (hwy ? 0.9 : 0.15), Y_ROAD);
    if (hwy) {
      // grass shoulders + guardrails
      for (const sgn of [-1, 1]) {
        const off = sgn * (hw + 1.35);
        const rail = offsetPolyline(c, off);
        const len = plen(rail);
        P.color('#b9bec4');
        P.ribbon(rail, -0.08, 0.08, 0.72);
        P.wall(rail, 0, 0.5, 0.72, 1);
        P.wall(rail, 0, 0.5, 0.72, -1);
        P.color('#80868c');
        for (let s = 1; s < len; s += 4) { const p = pointAt(rail, s); P.box(p.x, 0.36, p.z, 0.14, 0.72, 0.14); }
      }
    } else {
      // sidewalks both sides with curb faces
      for (const sgn of [-1, 1]) {
        const inner = sgn * hw, outer = sgn * (hw + SIDEWALK_W);
        W.color(theme.sidewalk);
        W.ribbon(c, Math.min(inner, outer), Math.max(inner, outer), Y_WALK);
        W.color(theme.curb);
        W.ribbon(c, sgn > 0 ? inner : inner - 0.28, sgn > 0 ? inner + 0.28 : inner, Y_WALK + 0.003);
        W.wall(c, inner, Y_ROAD - 0.02, Y_WALK, sgn > 0 ? -1 : 1);
        W.color(theme.sidewalk, 0.8);
        W.wall(c, outer, -0.01, Y_WALK, sgn > 0 ? 1 : -1);
      }
    }
    // markings
    const dashes = (off: number, wdt: number, dash: number, gap: number, col: string) => {
      K.color(col);
      const len = plen(c);
      for (let s = 1; s < len - 1; s += dash + gap) {
        const seg = slice(c, s, Math.min(len - 1, s + dash));
        if (seg.length >= 4) K.ribbon(seg, off - wdt / 2, off + wdt / 2, Y_MARK);
      }
    };
    const solid = (off: number, wdt: number, col: string) => { K.color(col); K.ribbon(c, off - wdt / 2, off + wdt / 2, Y_MARK); };
    const n = road.def.lanes ?? 1;
    if (road.def.oneWay) {
      for (let k = 1; k < n; k++) dashes((k - n / 2) * LANE_W, 0.14, 3, 4, '#f2f0ea');
      solid(-hw + 0.3, 0.14, '#f2f0ea');
      solid(hw - 0.3, 0.14, '#f2f0ea');
    } else {
      solid(-0.13, 0.12, '#f0c43a');
      solid(0.13, 0.12, '#f0c43a');
      for (let k = 1; k < n; k++) { dashes(k * LANE_W, 0.14, 3, 4, '#f2f0ea'); dashes(-k * LANE_W, 0.14, 3, 4, '#f2f0ea'); }
      if (n >= 2 || hwy) { solid(-hw + 0.3, 0.14, '#f2f0ea'); solid(hw - 0.3, 0.14, '#f2f0ea'); }
    }
  }

  // ------------------------------------------------------------------ junctions
  for (const j of net.junctions.values()) {
    if (j.kind === 'edge') continue;
    buildJunction(j);
  }

  function uwToWorld(j: Junction, a: Side, bside: Side, pts: number[]): number[] {
    const [ax, az] = SIDE_DIR[a];
    const [bx, bz] = SIDE_DIR[bside];
    const out: number[] = [];
    for (let i = 0; i < pts.length; i += 2) {
      const u = pts[i], w = pts[i + 1];
      out.push(j.x + ax * u + bx * w, j.z + az * u + bz * w);
    }
    return out;
  }

  function buildJunction(j: Junction) {
    const m = j.mouth;
    const allNoWalk = [...j.roads.values()].every((r) => r.def.noSidewalk);
    R.color(asphaltColor);
    if (j.kind === 'roundabout') {
      const disc = sampleArc(j.x, j.z, j.R + 0.15, 0, Math.PI * 2, 1.2);
      disc.length -= 2;
      R.polygon(disc, Y_ROAD);
      for (const [side, road] of j.roads) {
        const [dx, dz] = SIDE_DIR[side];
        const mid = (j.R - 1 + m) / 2;
        R.flatRect(j.x + dx * mid, j.z + dz * mid, dx ? m - j.R + 1 : road.halfWidth * 2 + 0.3, dz ? m - j.R + 1 : road.halfWidth * 2 + 0.3, Y_ROAD);
      }
      // central island
      const ir = j.ringR - LANE_W * 0.6;
      const island = sampleArc(j.x, j.z, ir, 0, Math.PI * 2, 1.2);
      island.length -= 2;
      W.color('#e8e4da');
      W.polygon(island, Y_WALK + 0.06, Y_ROAD);
      const inner = sampleArc(j.x, j.z, ir - 0.6, 0, Math.PI * 2, 1.2);
      inner.length -= 2;
      G.color(theme.groundAlt);
      G.polygon(inner, Y_WALK + 0.08);
      // red/white curb dashes around island
      K.color('#d8463b');
      for (let a = 0; a < Math.PI * 2; a += 0.5) {
        const arc = sampleArc(j.x, j.z, ir + 0.01, a, a + 0.25, 0.5);
        K.ribbon(arc, -0.25, 0.25, Y_WALK + 0.065);
      }
      // ring lane edge dashes
      K.color('#f2f0ea');
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const arc = sampleArc(j.x, j.z, j.R - 0.35, a, a + 0.15, 0.5);
        K.ribbon(arc, -0.07, 0.07, Y_MARK);
      }
      // centerpiece: fountain + trees
      P.color('#cfc9bc');
      P.cylinder(j.x, Y_WALK, j.z, 2.6, 2.6, 0.55, 16);
      P.color('#5fa8c8');
      P.cylinder(j.x, Y_WALK + 0.5, j.z, 2.2, 2.2, 0.1, 16);
      P.color('#e3ddd0');
      P.cylinder(j.x, Y_WALK, j.z, 0.45, 0.3, 2.2, 8);
      P.cylinder(j.x, Y_WALK + 2.2, j.z, 0.9, 0.9, 0.2, 10);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        tree(j.x + Math.cos(a) * (ir - 2.2), j.z + Math.sin(a) * (ir - 2.2), rng.range(0.75, 0.95));
      }
    } else if (j.kind === 'crossing') {
      const side = [...j.roads.keys()][0];
      const road = j.roads.get(side)!;
      const [dx, dz] = SIDE_DIR[side];
      const hw = road.halfWidth;
      R.flatRect(j.x, j.z, dx ? m * 2 + 0.2 : hw * 2 + 0.3, dz ? m * 2 + 0.2 : hw * 2 + 0.3, Y_ROAD);
      for (const sgn of [-1, 1]) {
        const lx = -dz * sgn, lz = dx * sgn;
        const o = hw + SIDEWALK_W / 2;
        const cx = j.x + lx * o, cz = j.z + lz * o;
        const len = m * 2 + 0.1;
        W.color(theme.sidewalk);
        W.flatRect(cx, cz, dx ? len : SIDEWALK_W, dz ? len : SIDEWALK_W, Y_WALK);
        W.color(theme.curb);
        const cc = hw + 0.14;
        W.flatRect(j.x + lx * cc, j.z + lz * cc, dx ? len : 0.28, dz ? len : 0.28, Y_WALK + 0.003);
        // curb faces
        const ax = j.x + lx * hw - dx * m, az = j.z + lz * hw - dz * m;
        const bx = j.x + lx * hw + dx * m, bz = j.z + lz * hw + dz * m;
        W.color(theme.curb);
        const wallPts = sgn > 0 ? [bx, bz, ax, az] : [ax, az, bx, bz];
        W.wall(wallPts, 0, Y_ROAD - 0.02, Y_WALK, -1);
      }
    } else {
      R.flatRect(j.x, j.z, m * 2 + 0.1, m * 2 + 0.1, Y_ROAD);
      if (!allNoWalk) {
        const quads: [Side, Side][] = [['N', 'E'], ['E', 'S'], ['S', 'W'], ['W', 'N']];
        for (const [a, bb] of quads) {
          const ra = j.roads.get(a), rb = j.roads.get(bb);
          const hA = ra?.halfWidth ?? 0, hB = rb?.halfWidth ?? 0;
          let poly: number[];
          let curb: number[] = [];
          if (ra && rb) {
            const uS = hB, wS = hA, rc = 2.6;
            const uE = Math.max(m, uS + SIDEWALK_W), wE = Math.max(m, wS + SIDEWALK_W);
            const arc: number[] = [];
            for (let t = 0; t <= 8; t++) {
              const ang = -Math.PI / 2 - (t / 8) * (Math.PI / 2);
              arc.push(uS + rc + Math.cos(ang) * rc, wS + rc + Math.sin(ang) * rc);
            }
            poly = [uE, wS, ...arc, uS, wE, uE, wE];
            curb = [uE, wS, ...arc, uS, wE];
          } else if (ra) {
            const wS = j.R, wE = Math.max(m, wS + SIDEWALK_W);
            poly = [0, wS, m, wS, m, wE, 0, wE];
            curb = [0, wS, m, wS];
          } else if (rb) {
            const uS = j.R, uE = Math.max(m, uS + SIDEWALK_W);
            poly = [uS, 0, uE, 0, uE, m, uS, m];
            curb = [uS, m, uS, 0];
          } else {
            const s0 = j.R, s1 = Math.max(m, s0 + SIDEWALK_W);
            poly = [s0, s0, s1, s0, s1, s1, s0, s1];
          }
          const world = uwToWorld(j, a, bb, poly);
          W.color(theme.sidewalk);
          W.polygon(world, Y_WALK, -0.01);
          void curb;
        }
      }
    }

    // crosswalk zebras
    for (const cw of j.crosswalks) {
      const ux = Math.sin(cw.angle), uz = Math.cos(cw.angle); // along crosswalk
      K.color('#f4f2ec');
      const stripes = Math.floor(cw.length / 1.05);
      for (let k = 0; k < stripes; k++) {
        const t = -cw.length / 2 + 0.55 + k * 1.05;
        if (Math.abs(t) > cw.length / 2 - 0.4) continue;
        const x = cw.cx + ux * t, z = cw.cz + uz * t;
        K.flatRect(x, z, CROSSWALK_W - 0.5, 0.55, Y_MARK, cw.angle);
      }
    }

    // stop / yield lines and arrows per incoming lane
    for (const [side, lanes] of j.incoming) {
      for (const lane of lanes) markApproach(j, side, lane);
    }
  }

  function markApproach(j: Junction, side: Side, lane: Edge) {
    const p = { x: 0, z: 0, h: 0 };
    lane.sample(lane.length, p);
    const fx = Math.sin(p.h), fz = Math.cos(p.h);
    const minor = lane.out.some((c) => c.rank === 0);
    const signal = j.kind === 'signal' || j.kind === 'crossing';
    if (signal || (j.kind === 'priority' && minor)) {
      K.color('#f4f2ec');
      K.flatRect(p.x - fx * 0.5, p.z - fz * 0.5, LANE_W - 0.25, 0.5, Y_MARK, p.h);
      if (j.kind === 'priority' && lane.laneIndex === (lane.nLanes - 1)) stopSign(j, side, lane, p);
    } else if (j.kind === 'roundabout') {
      K.color('#f4f2ec');
      for (let k = -1; k <= 1; k++) {
        const rx = -fz, rz = fx;
        const cx = p.x - fx * 0.6 + rx * k * 0.95, cz = p.z - fz * 0.6 + rz * k * 0.95;
        // triangle pointing toward approaching traffic
        const tip = [cx - fx * 0.7, cz - fz * 0.7];
        const l = [cx + rx * 0.38, cz + rz * 0.38], r = [cx - rx * 0.38, cz - rz * 0.38];
        K.tri(tip[0], Y_MARK, tip[1], l[0], Y_MARK, l[1], r[0], Y_MARK, r[1]);
        K.tri(tip[0], Y_MARK, tip[1], r[0], Y_MARK, r[1], l[0], Y_MARK, l[1]);
      }
    }
    // arrows
    if (lane.length > 16 && j.kind !== 'crossing') {
      const turns = new Set(lane.out.map((c) => c.turn));
      const s = lane.length - 7.5;
      const q = { x: 0, z: 0, h: 0 };
      lane.sample(s, q);
      arrow(q.x, q.z, q.h, turns.has('straight') || turns.has('enter'), turns.has('left'), turns.has('right'));
    }
  }

  function arrow(x: number, z: number, h: number, straight: boolean, left: boolean, right: boolean) {
    const c = Math.cos(h), s = Math.sin(h);
    const T = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    const rect = (lx0: number, lz0: number, lx1: number, lz1: number) => {
      const a = T(lx0, lz0), b = T(lx1, lz0), cc = T(lx1, lz1), d = T(lx0, lz1);
      K.quad([a[0], Y_MARK, a[1]], [d[0], Y_MARK, d[1]], [cc[0], Y_MARK, cc[1]], [b[0], Y_MARK, b[1]]);
    };
    const head = (lx: number, lz: number, dirx: number, dirz: number) => {
      const px = -dirz, pz = dirx;
      const tip = T(lx + dirx * 0.9, lz + dirz * 0.9);
      const l = T(lx + px * 0.5, lz + pz * 0.5), r = T(lx - px * 0.5, lz - pz * 0.5);
      K.tri(tip[0], Y_MARK, tip[1], l[0], Y_MARK, l[1], r[0], Y_MARK, r[1]);
      K.tri(tip[0], Y_MARK, tip[1], r[0], Y_MARK, r[1], l[0], Y_MARK, l[1]);
    };
    K.color('#f4f2ec');
    rect(-0.12, -1.6, 0.12, straight ? 0.7 : 0.25);
    if (straight) head(0, 0.7, 0, 1);
    // local +x is left of heading? right-of-heading = (-cos h, sin h) => local -x. So left turn arrow points +x.
    if (left) { rect(0, 0.0, 0.75, 0.25); head(0.75, 0.12, 1, 0); }
    if (right) { rect(-0.75, 0.0, 0, 0.25); head(-0.75, 0.12, -1, 0); }
  }

  function stopSign(j: Junction, side: Side, lane: Edge, p: { x: number; z: number; h: number }) {
    const road = j.roads.get(side)!;
    const rx = -Math.cos(p.h), rz = Math.sin(p.h);
    const off = road.halfWidth - lane.laneIndex * LANE_W - LANE_W / 2 + 1.2;
    const x = p.x + rx * off - Math.sin(p.h) * 0.8, z = p.z + rz * off - Math.cos(p.h) * 0.8;
    P.color('#9aa0a6');
    P.cylinder(x, Y_WALK, z, 0.06, 0.06, 2.4, 6, false);
    // octagon facing oncoming traffic (normal = -heading)
    P.color('#d8263b');
    const n = 8, r = 0.55, cy = Y_WALK + 2.5;
    const fx = -Math.sin(p.h), fz = -Math.cos(p.h);
    const px = -fz, pz = fx;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2 + Math.PI / 8, a1 = ((k + 1) / n) * Math.PI * 2 + Math.PI / 8;
      const A = [x + px * Math.cos(a0) * r + fx * 0.04, cy + Math.sin(a0) * r, z + pz * Math.cos(a0) * r + fz * 0.04];
      const Bq = [x + px * Math.cos(a1) * r + fx * 0.04, cy + Math.sin(a1) * r, z + pz * Math.cos(a1) * r + fz * 0.04];
      P.tri(x + fx * 0.04, cy, z + fz * 0.04, A[0], A[1], A[2], Bq[0], Bq[1], Bq[2]);
      P.tri(x + fx * 0.04, cy, z + fz * 0.04, Bq[0], Bq[1], Bq[2], A[0], A[1], A[2]);
    }
    P.color('#f4f2ec');
    P.box(x + fx * 0.06, cy, z + fz * 0.06, 0.6, 0.12, 0.02, p.h);
  }

  // ------------------------------------------------------------------ props: trees, lamps, benches
  function tree(x: number, z: number, s = 1, style: Theme['treeStyle'] = theme.treeStyle) {
    const st = style === 'mixed' ? (rng.chance(0.5) ? 'round' : 'pine') : style;
    const col = rng.pick(theme.trees);
    P.color('#7a5a3e');
    if (st === 'palm') {
      const h = 5.5 * s;
      let px = x, pz = z;
      const lean = rng.range(0, Math.PI * 2), lv = rng.range(0.05, 0.12);
      for (let k = 0; k < 5; k++) {
        const nx = px + Math.cos(lean) * lv * k * 0.3, nz = pz + Math.sin(lean) * lv * k * 0.3;
        P.cylinder(nx, (k * h) / 5, nz, 0.22 * s, 0.18 * s, h / 5 + 0.05, 6, false);
        px = nx; pz = nz;
      }
      P.color(col);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rng.range(-0.2, 0.2);
        _e.set(-0.45, a, 0, 'YXZ');
        _q.setFromEuler(_e);
        _m.compose(new THREE.Vector3(px + Math.sin(a) * 1.0 * s, h - 0.2, pz + Math.cos(a) * 1.0 * s), _q, new THREE.Vector3(0.45 * s, 0.08, 2.0 * s));
        P.addGeometry(boxGeo, _m);
      }
      return;
    }
    if (st === 'pine') {
      P.cylinder(x, 0, z, 0.18 * s, 0.14 * s, 1.2 * s, 6, false);
      P.color(col, 0.85);
      P.cylinder(x, 1.0 * s, z, 1.7 * s, 0, 2.4 * s, 7);
      P.color(col, 1);
      P.cylinder(x, 2.3 * s, z, 1.3 * s, 0, 2.0 * s, 7);
      P.color(col, 1.12);
      P.cylinder(x, 3.4 * s, z, 0.85 * s, 0, 1.6 * s, 7);
      return;
    }
    P.cylinder(x, 0, z, 0.2 * s, 0.15 * s, 1.9 * s, 6, false);
    P.color(col);
    const r = rng.range(1.3, 1.8) * s;
    _m.compose(new THREE.Vector3(x, 1.9 * s + r * 0.7, z), _q.setFromEuler(_e.set(rng.range(0, 1), rng.range(0, 6), 0)), new THREE.Vector3(r, r * 0.9, r));
    P.addGeometry(ico(0), _m, [-1, 1, 0.78]);
    P.color(col, 1.12);
    const r2 = r * 0.65;
    _m.compose(new THREE.Vector3(x + rng.range(-0.5, 0.5) * s, 1.9 * s + r * 1.35, z + rng.range(-0.5, 0.5) * s), _q.setFromEuler(_e.set(rng.range(0, 1), rng.range(0, 6), 0)), new THREE.Vector3(r2, r2 * 0.9, r2));
    P.addGeometry(ico(0), _m, [-1, 1, 0.85]);
  }
  function streetLight(x: number, z: number, dirx: number, dirz: number) {
    P.color('#4d5258');
    P.cylinder(x, Y_WALK, z, 0.09, 0.07, 5.6, 6, false);
    const ax = x + dirx * 1.4, az = z + dirz * 1.4;
    P.box((x + ax) / 2, Y_WALK + 5.55, (z + az) / 2, Math.abs(dirx) * 1.4 + 0.1, 0.09, Math.abs(dirz) * 1.4 + 0.1);
    P.color('#3a3e44');
    P.box(ax, Y_WALK + 5.45, az, 0.55, 0.16, 0.55);
    P.color('#fff3c8');
    P.box(ax, Y_WALK + 5.35, az, 0.4, 0.05, 0.4);
    lamps.push({ x: ax, y: Y_WALK + 5.3, z: az });
    // night glow: bulb sprite + light pool on the ground
    L.color('#ffd9a0', 0.9);
    L.flatRect(ax, az, 9, 9, Y_MARK + 0.01);
    L.color('#ffe7b8', 1);
    L.flatRect(ax, az, 1.6, 1.6, Y_WALK + 5.32);
  }

  function bench(x: number, z: number, ry: number) {
    P.color('#8a6a4a');
    P.box(x, Y_WALK + 0.45, z, 1.6, 0.08, 0.45, ry);
    const bx = Math.sin(ry) * -0.2, bz = Math.cos(ry) * -0.2;
    P.box(x + bx, Y_WALK + 0.75, z + bz, 1.6, 0.4, 0.07, ry);
    P.color('#3a3e44');
    P.box(x, Y_WALK + 0.22, z, 1.4, 0.44, 0.35, ry);
  }

  // sidewalk dressing along roads
  for (const road of net.roads) {
    if (road.def.noSidewalk) continue;
    const c = road.center;
    const len = plen(c);
    if (len < 12) continue;
    const hw = road.halfWidth;
    for (const sgn of [-1, 1]) {
      const lampOff = sgn * (hw + 0.55);
      const treeOff = sgn * (hw + SIDEWALK_W - 0.9);
      const phase = sgn > 0 ? 6 : 19;
      for (let s = phase; s < len - 5; s += 26) {
        const p = pointAt(c, s);
        const rx = -p.dz, rz = p.dx;
        streetLight(p.x + rx * lampOff, p.z + rz * lampOff, -rx * sgn, -rz * sgn);
      }
      if (theme.treeDensity >= 0.4) {
        for (let s = phase + 9; s < len - 5; s += theme.treeDensity > 0.9 ? 11 : 15) {
          const p = pointAt(c, s);
          const rx = -p.dz, rz = p.dx;
          const x = p.x + rx * treeOff, z = p.z + rz * treeOff;
          W.color('#6b5a48');
          W.flatRect(x, z, 1.3, 1.3, Y_WALK + 0.004, Math.atan2(p.dx, p.dz));
          tree(x, z, rng.range(0.62, 0.8), theme.treeStyle === 'pine' ? 'round' : theme.treeStyle);
        }
      }
      if (rng.chance(0.7)) {
        const s = rng.range(10, Math.max(11, len - 10));
        const p = pointAt(c, s);
        const rx = -p.dz, rz = p.dx;
        const o = sgn * (hw + SIDEWALK_W - 0.6);
        bench(p.x + rx * o, p.z + rz * o, Math.atan2(-rx * sgn, -rz * sgn));
      }
      if (rng.chance(0.5)) {
        const s = rng.range(8, Math.max(9, len - 8));
        const p = pointAt(c, s);
        const rx = -p.dz, rz = p.dx;
        const o = sgn * (hw + 0.6);
        P.color('#d8463b');
        P.cylinder(p.x + rx * o, Y_WALK, p.z + rz * o, 0.16, 0.14, 0.55, 6);
        P.cylinder(p.x + rx * o, Y_WALK + 0.55, p.z + rz * o, 0.1, 0.02, 0.12, 6);
      }
    }
  }

  // utility poles with wires
  if (theme.utilityPoles) {
    for (const road of net.roads) {
      if (road.def.noSidewalk) continue;
      const c = road.center;
      const len = plen(c);
      const off = road.halfWidth + SIDEWALK_W - 0.35;
      let prev: number[] | null = null;
      for (let s = 3; s < len - 3; s += 18) {
        const p = pointAt(c, s);
        const x = p.x - p.dz * off, z = p.z + p.dx * off;
        P.color('#8a7a68');
        P.cylinder(x, Y_WALK, z, 0.13, 0.1, 8, 6, false);
        P.color('#5b5048');
        P.box(x, Y_WALK + 7.5, z, 1.6, 0.12, 0.12, Math.atan2(p.dx, p.dz) + Math.PI / 2);
        if (prev) {
          P.color('#2a2a2e');
          for (const k of [-0.65, 0, 0.65]) {
            const ox = -p.dz * 0, oz = p.dx * 0;
            const ax = prev[0] + prev[2] * k + ox, az = prev[1] + prev[3] * k + oz;
            const bx = x + p.dx * k, bz = z + p.dz * k;
            const sag = 0.5;
            const pts: number[][] = [];
            for (let t = 0; t <= 4; t++) {
              const f = t / 4;
              pts.push([ax + (bx - ax) * f, Y_WALK + 7.55 - Math.sin(f * Math.PI) * sag, az + (bz - az) * f]);
            }
            for (let t = 0; t < 4; t++) {
              const A = pts[t], Bp = pts[t + 1];
              P.quad([A[0], A[1] - 0.03, A[2]], [Bp[0], Bp[1] - 0.03, Bp[2]], [Bp[0], Bp[1] + 0.03, Bp[2]], [A[0], A[1] + 0.03, A[2]]);
              P.quad([Bp[0], Bp[1] - 0.03, Bp[2]], [A[0], A[1] - 0.03, A[2]], [A[0], A[1] + 0.03, A[2]], [Bp[0], Bp[1] + 0.03, Bp[2]]);
            }
          }
        }
        prev = [x, z, p.dx, p.dz];
      }
    }
  }

  // ------------------------------------------------------------------ buildings
  const bayW = 3.2, floorH = 3.1;

  function facadeBox(T: MeshBuilder, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, wall: string, roof: string,
    style: number, groundStyle = -1, roofFlat = true) {
    const nf = Math.max(1, Math.round((y1 - y0) / floorH));
    const walls: [number[], number[], number][] = [
      [[x0, z1], [x1, z1], x1 - x0], [[x1, z1], [x1, z0], z1 - z0], [[x1, z0], [x0, z0], x1 - x0], [[x0, z0], [x0, z1], z1 - z0],
    ];
    T.color(wall);
    for (const [a, bq, w] of walls) {
      const nb = Math.max(1, Math.round(w / bayW));
      const bands: [number, number, number, number, number][] = [];
      if (groundStyle >= 0 && nf >= 2) {
        bands.push([y0, y0 + floorH, groundStyle, 0, 1]);
        bands.push([y0 + floorH, y1, style, 0, nf - 1]);
      } else bands.push([y0, y1, style, 0, nf]);
      for (const [ya, yb, st, va, vb] of bands) {
        const S = st * 1000;
        const lo = ya === y0 ? 0.72 : 1;
        T.quad([a[0], ya, a[1]], [bq[0], ya, bq[1]], [bq[0], yb, bq[1]], [a[0], yb, a[1]], [S, va, S + nb, va, S + nb, vb, S, vb], [lo, lo, 1, 1]);
      }
    }
    if (roofFlat) {
      T.color(roof);
      T.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [-1, 0, -1, 0, -1, 0, -1, 0]);
    }
  }

  function noUV(T: MeshBuilder, from: number) {
    for (let k = from * 2; k < T.uv.length; k += 2) T.uv[k] = -1;
  }

  function parapet(T: MeshBuilder, x0: number, x1: number, z0: number, z1: number, y: number, col: string) {
    const from = T.vertexCount;
    T.color(col);
    const t = 0.25, h = 0.5;
    T.box((x0 + x1) / 2, y + h / 2, z1 - t / 2, x1 - x0, h, t);
    T.box((x0 + x1) / 2, y + h / 2, z0 + t / 2, x1 - x0, h, t);
    T.box(x0 + t / 2, y + h / 2, (z0 + z1) / 2, t, h, z1 - z0 - 2 * t);
    T.box(x1 - t / 2, y + h / 2, (z0 + z1) / 2, t, h, z1 - z0 - 2 * t);
    noUV(T, from);
  }

  function roofJunk(T: MeshBuilder, x0: number, x1: number, z0: number, z1: number, y: number, nycTank = false) {
    const from = T.vertexCount;
    const n = rng.int(1, 3);
    for (let i = 0; i < n; i++) {
      const w = rng.range(1, 2.2), d = rng.range(1, 2);
      const x = rng.range(x0 + w, x1 - w), z = rng.range(z0 + d, z1 - d);
      if (x1 - x0 < 3 || z1 - z0 < 3) break;
      T.color('#b9bec4');
      T.box(x, y + 0.45, z, w, 0.9, d);
      T.color('#8e959c');
      T.cylinder(x, y + 0.9, z, 0.3, 0.3, 0.12, 8);
    }
    if (nycTank && x1 - x0 > 5) {
      const x = (x0 + x1) / 2 + rng.range(-1, 1), z = (z0 + z1) / 2 + rng.range(-1, 1);
      T.color('#5b4636');
      for (const [ox, oz] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]]) T.box(x + ox, y + 0.6, z + oz, 0.12, 1.2, 0.12);
      T.color('#8a6a4a');
      T.cylinder(x, y + 1.2, z, 1.0, 1.0, 1.6, 10, false);
      T.color('#4a3b30');
      T.cylinder(x, y + 2.8, z, 1.05, 0, 0.7, 10);
    }
    noUV(T, from);
  }

  function gableRoof(T: MeshBuilder, x0: number, x1: number, z0: number, z1: number, y: number, rh: number, col: string, alongX: boolean) {
    const from = T.vertexCount;
    T.color(col);
    const o = 0.35;
    if (alongX) {
      const zm = (z0 + z1) / 2;
      T.taper(x0 - o, x1 + o, z0 - o, z1 + o, y, x0 - o, x1 + o, zm - 0.05, zm + 0.05, y + rh, 0, 0, 0, 0, true, 0.9);
    } else {
      const xm = (x0 + x1) / 2;
      T.taper(x0 - o, x1 + o, z0 - o, z1 + o, y, xm - 0.05, xm + 0.05, z0 - o, z1 + o, y + rh, 0, 0, 0, 0, true, 0.9);
    }
    noUV(T, from);
  }

  /** Builds a building in local space (front faces +z, centered at origin) into T (facade) and Q (props). */
  function makeBuilding(kind: BuildingKind, w: number, d: number, T: MeshBuilder, Q: MeshBuilder): number {
    const x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
    const wall = rng.pick(theme.walls), roof = rng.pick(theme.roofs), acc = rng.pick(theme.accents);
    const [f0, f1] = theme.floors;
    switch (kind) {
      case 'house': {
        const floors = rng.int(1, 2);
        const h = floors * floorH;
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, 0, -1, false);
        gableRoof(T, x0, x1, z0, z1, h, rng.range(1.6, 2.4), roof, w > d);
        // door + porch
        Q.color('#6b4a36');
        Q.box(rng.range(x0 + 1.2, x1 - 1.2), 1.05, z1 + 0.04, 0.95, 2.1, 0.1);
        Q.color('#d9d4c8');
        Q.box(0, 0.08, z1 + 0.7, Math.min(3, w - 1), 0.16, 1.4);
        if (rng.chance(0.6)) { Q.color('#8a6a5a'); Q.box(x1 - 1.0, h + 1.2, (z0 + z1) / 2 - 0.8, 0.6, 1.6, 0.6); }
        return h + 2;
      }
      case 'apartment': {
        const floors = Math.max(2, Math.round(rng.range(f0, f1) * tall * 0.8));
        const h = floors * floorH;
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, rng.chance(0.5) ? 4 : 0, rng.chance(0.5) ? 2 : -1);
        parapet(T, x0, x1, z0, z1, h, wall);
        roofJunk(T, x0, x1, z0, z1, h, level.theme === 'nyc');
        // balconies
        const nb = Math.max(1, Math.round(w / bayW));
        const bw = w / nb;
        const from = Q.vertexCount;
        for (let f = 1; f < floors; f++) {
          for (let k = 0; k < nb; k++) {
            if ((k + f) % 2) continue;
            const cx = x0 + bw * (k + 0.5);
            Q.color('#d9d6cf');
            Q.box(cx, f * floorH + 0.06, z1 + 0.55, bw * 0.8, 0.14, 1.1);
            Q.color('#5b6168');
            Q.box(cx, f * floorH + 0.55, z1 + 1.08, bw * 0.8, 0.9, 0.05);
          }
        }
        void from;
        return h;
      }
      case 'shop': {
        const floors = Math.max(1, Math.round(rng.range(Math.max(1, f0 - 1), Math.max(2, f1 - 2)) * Math.min(tall, 1.3)));
        const h = floors * floorH + 0.4;
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, floors > 1 ? (rng.chance(0.5) ? 0 : 4) : 2, 2);
        parapet(T, x0, x1, z0, z1, h, wall);
        // awning
        Q.color(acc);
        awning(Q, x0 + 0.3, x1 - 0.3, z1, 2.95, 1.4, 0.5);
        Q.color('#f4f2ec');
        Q.box(0, 2.95, z1 + 0.03, w - 0.6, 0.12, 0.08);
        if (theme.signs) {
          Q.color(rng.pick(theme.accents), 1.15);
          Q.box(rng.range(x0 + 1.5, x1 - 1.5), Math.min(h - 0.6, 3.6), z1 + 0.15, Math.min(3.5, w * 0.6), 0.7, 0.2);
        }
        return h;
      }
      case 'office': {
        const floors = Math.max(3, Math.round(rng.range(f0, f1) * tall));
        const h = floors * floorH;
        const st = rng.chance(0.7) ? 1 : 4;
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, st, 2);
        parapet(T, x0, x1, z0, z1, h, '#d9d6cf');
        roofJunk(T, x0, x1, z0, z1, h);
        return h;
      }
      case 'tower': {
        const floors = Math.max(6, Math.round(rng.range(f0 + 1, f1 + 3) * tall));
        const h1 = Math.round(floors * 0.6) * floorH;
        const h2 = floors * floorH;
        facadeBox(T, x0, x1, z0, z1, 0, h1, wall, roof, 1, 2);
        const i = Math.min(w, d) * 0.15;
        facadeBox(T, x0 + i, x1 - i, z0 + i, z1 - i, h1, h2, wall, roof, 1);
        parapet(T, x0 + i, x1 - i, z0 + i, z1 - i, h2, '#d9d6cf');
        const from = T.vertexCount;
        if (rng.chance(0.5)) {
          T.color('#3f444a');
          T.cylinder(0, h2, 0, Math.min(w, d) * 0.22, Math.min(w, d) * 0.22, 0.2, 12);
          T.color('#f2c230');
          T.cylinder(0, h2 + 0.2, 0, Math.min(w, d) * 0.12, Math.min(w, d) * 0.12, 0.02, 12);
        } else {
          T.color('#b9bec4');
          T.cylinder(0, h2, 0, 0.12, 0.05, 6, 6);
        }
        noUV(T, from);
        return h2 + 6;
      }
      case 'shophouse': {
        const floors = Math.max(2, Math.round(rng.range(f0, f1)));
        const h = floors * floorH;
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, 5, 2);
        parapet(T, x0, x1, z0, z1, h, wall);
        Q.color(rng.pick(theme.accents));
        awning(Q, x0, x1, z1, 3.0, 1.2, 0.4);
        if (theme.signs) {
          Q.color(rng.pick(theme.accents), 1.2);
          Q.box(x1 - 0.4, Math.min(h - 1, 5.5), z1 + 0.8, 0.25, 2.6, 1.2);
          Q.color('#f4f2ec');
          Q.box(0, 3.4, z1 + 0.12, w * 0.7, 0.6, 0.12);
        }
        roofJunk(T, x0, x1, z0, z1, h);
        return h;
      }
      case 'warehouse': {
        const h = rng.range(5.5, 8);
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, 3, -1, false);
        const from = T.vertexCount;
        // saw-tooth or shallow gable
        if (rng.chance(0.5) && w > 10) {
          const n = Math.max(2, Math.round(w / 5));
          const sw = w / n;
          T.color(roof);
          for (let k = 0; k < n; k++) {
            const a = x0 + k * sw;
            T.taper(a, a + sw, z0, z1, h, a + sw - 0.2, a + sw, z0, z1, h + 1.6, 0, 0, 0, 0, true, 0.9);
            T.color('#9fc3d8');
            T.quad([a + sw - 0.2, h + 1.6, z1], [a + sw - 0.2, h + 1.6, z0], [a + sw - 0.18, h + 0.4, z0], [a + sw - 0.18, h + 0.4, z1]);
            T.color(roof);
          }
        } else gableRoof(T, x0, x1, z0, z1, h, 1.4, roof, w > d);
        noUV(T, from);
        // loading doors
        Q.color('#5b6168');
        const nd = Math.max(1, Math.floor(w / 6));
        for (let k = 0; k < nd; k++) Q.box(x0 + (k + 0.5) * (w / nd), 1.9, z1 + 0.05, 3.2, 3.8, 0.1);
        Q.color('#e0a23a');
        for (let k = 0; k < nd; k++) Q.box(x0 + (k + 0.5) * (w / nd), 3.95, z1 + 0.08, 3.4, 0.2, 0.12);
        return h + 1.6;
      }
      case 'factory': {
        const h = rng.range(6, 9);
        facadeBox(T, x0, x1, z0, z1, 0, h, wall, roof, 3);
        parapet(T, x0, x1, z0, z1, h, wall);
        const from = T.vertexCount;
        const n = rng.int(1, 2);
        for (let k = 0; k < n; k++) {
          const cx = x0 + 2 + k * 3, cz = z0 + 2;
          const ch = h + rng.range(9, 14);
          T.color('#b5482f');
          T.cylinder(cx, h, cz, 0.9, 0.7, ch - h, 10);
          T.color('#f4f2ec');
          T.cylinder(cx, ch - 2.2, cz, 0.74, 0.72, 0.8, 10, false);
          T.color('#3a3e44');
          T.cylinder(cx, ch, cz, 0.76, 0.76, 0.25, 10);
          chimneysLocal.push([cx, ch + 0.3, cz]);
        }
        // pipes
        T.color('#9aa0a6');
        T.box(0, h + 0.6, z1 - 1, w * 0.8, 0.5, 0.5);
        noUV(T, from);
        return h + 12;
      }
      case 'tanks': {
        const n = Math.max(1, Math.floor(w / 6));
        for (let k = 0; k < n; k++) {
          const cx = x0 + (k + 0.5) * (w / n);
          const r = Math.min(w / n, d) * 0.4;
          const h = rng.range(5, 8);
          Q.color(k % 2 ? '#e6e4de' : '#cfd6db');
          Q.cylinder(cx, 0, 0, r, r, h, 14, false);
          Q.color('#b9bec4');
          Q.cylinder(cx, h, 0, r, r * 0.3, r * 0.35, 14);
          Q.color('#e0a23a');
          Q.cylinder(cx, h * 0.45, 0, r + 0.03, r + 0.03, 0.4, 14, false);
        }
        return 8;
      }
      case 'school': {
        const h = floorH * 2;
        facadeBox(T, x0, x1, z0 + d * 0.45, z1, 0, h, '#e9c9a0', '#9a5a46', 0, -1, false);
        gableRoof(T, x0, x1, z0 + d * 0.45, z1, h, 1.8, '#a85a46', true);
        // entrance block + clock
        facadeBox(T, -2.2, 2.2, z1 - 0.2, z1 + 1.6, 0, h + 1.2, '#f2e2c6', '#7c5a4c', 2, -1);
        Q.color('#f4f2ec');
        Q.cylinder(0, h + 0.2, z1 + 1.62, 0.6, 0.6, 0.06, 12);
        // yard with court
        Q.color('#c96a4a');
        Q.flatRect(0, z0 + d * 0.22, w * 0.8, d * 0.36, 0.03);
        Q.color('#f4f2ec');
        Q.box(0, 0.045, z0 + d * 0.22, w * 0.8 - 0.4, 0.01, 0.1);
        Q.box(0, 0.045, z0 + d * 0.22, 0.1, 0.01, d * 0.36 - 0.4);
        // flagpole
        Q.color('#d9d6cf');
        Q.cylinder(x1 - 1.2, 0, z1 + 1.5, 0.06, 0.05, 7, 6, false);
        Q.color('#d8463b');
        Q.box(x1 - 0.65, 6.4, z1 + 1.5, 1.1, 0.7, 0.03);
        // fence
        Q.color('#5b6168');
        Q.box(0, 0.6, z0 + 0.1, w, 1.2, 0.06);
        Q.box(x0 + 0.05, 0.6, 0, 0.06, 1.2, d);
        Q.box(x1 - 0.05, 0.6, 0, 0.06, 1.2, d);
        return h + 2;
      }
      case 'park': {
        Q.color(theme.groundAlt);
        Q.flatRect(0, 0, w, d, 0.02);
        Q.color('#d8cdb5');
        Q.flatRect(0, 0, w, 1.4, 0.03);
        Q.flatRect(0, 0, 1.4, d, 0.031);
        return 0;
      }
      case 'parking': {
        Q.color(theme.asphalt, 0.95);
        Q.flatRect(0, 0, w, d, 0.025);
        Q.color('#f2f0ea');
        const n = Math.floor(w / 2.8);
        for (let k = 0; k <= n; k++) {
          const x = x0 + k * (w / n);
          Q.box(x, 0.035, z0 + 2.6, 0.1, 0.01, 4.6);
          if (d > 14) Q.box(x, 0.035, z1 - 2.6, 0.1, 0.01, 4.6);
        }
        for (let k = 0; k < n; k++) if (rng.chance(0.55)) parkedCar(Q, x0 + (k + 0.5) * (w / n), z0 + 2.6, 0);
        if (d > 14) for (let k = 0; k < n; k++) if (rng.chance(0.55)) parkedCar(Q, x0 + (k + 0.5) * (w / n), z1 - 2.6, Math.PI);
        return 0;
      }
    }
    return 0;
  }

  /** Sloped canopy from the wall (z = zw, height y) out by depth, dropping by drop. */
  function awning(Q: MeshBuilder, x0: number, x1: number, zw: number, y: number, depth: number, drop: number) {
    const t = 0.08;
    const a = [x0, y, zw], b = [x1, y, zw], c = [x1, y - drop, zw + depth], d = [x0, y - drop, zw + depth];
    Q.quad(d, c, b, a);
    Q.quad([x0, y - t, zw], [x1, y - t, zw], [x1, y - drop - t, zw + depth], [x0, y - drop - t, zw + depth]);
    Q.quad([x0, y - drop - 0.35, zw + depth], [x1, y - drop - 0.35, zw + depth], c, d);
    Q.quad([x0, y - drop - 0.35, zw + depth], d, a, [x0, y - 0.35, zw]);
    Q.quad([x1, y - drop - 0.35, zw + depth], [x1, y - 0.35, zw], b, c);
  }

  function parkedCar(Q: MeshBuilder, x: number, z: number, ry: number) {
    const col = rng.pick(['#d8463b', '#2f7f8f', '#e0b13a', '#efe9dc', '#2c3e63', '#7f9c6b', '#b9bec4', '#3a3a40']);
    Q.color(col);
    Q.box(x, 0.55, z, 1.8, 0.7, 4.2, ry + Math.PI / 2 * 0 + 0);
    Q.color('#2b3440');
    Q.taper(-0.8, 0.8, -1.1, 1.0, 0.9, -0.7, 0.7, -0.8, 0.6, 1.45, x, 0, z, ry);
    Q.color(col, 1.05);
    Q.box(x + Math.sin(ry) * -0.1, 1.47, z + Math.cos(ry) * -0.1, 1.35, 0.06, 1.3, ry);
  }

  const chimneysLocal: [number, number, number][] = [];

  function place(kind: BuildingKind, cx: number, cz: number, w: number, d: number, ry: number) {
    const T = new MeshBuilder(), Q = new MeshBuilder();
    chimneysLocal.length = 0;
    const h = makeBuilding(kind, w, d, T, Q);
    _m.makeRotationY(ry).setPosition(cx, 0, cz);
    B.append(T, _m);
    P.append(Q, _m);
    for (const [x, y, z] of chimneysLocal) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(_m);
      chimneys.push({ x: v.x, y: v.y, z: v.z });
    }
    if (h > 0) obstacles.push({ x: cx, z: cz, w, d, ry, h });
    // ground lot under building (yard / plaza)
    if (kind !== 'park' && kind !== 'parking' && kind !== 'tanks') {
      const yard = kind === 'house' || kind === 'school';
      G.color(yard ? theme.lot : theme.paved ? theme.sidewalk : theme.lot, yard ? 1 : 0.96);
      const ex = yard ? 1.6 : 0.8;
      G.flatRect(cx, cz, w + ex * 2, d + ex * 2, 0.008, ry);
    }
    if (kind === 'house') {
      // little yard + hedge + maybe parked car on driveway
      const c = Math.cos(ry), s = Math.sin(ry);
      const fx = s, fz = c; // front dir
      const rx = c, rz = -s;
      if (rng.chance(0.5)) {
        P.color(rng.pick(theme.trees), 0.8);
        P.box(cx + fx * (d / 2 + 2.2) + rx * (-w / 2 + 0.4), 0.45, cz + fz * (d / 2 + 2.2) + rz * (-w / 2 + 0.4), 0.7, 0.9, 3.2, ry);
      }
      if (rng.chance(0.45)) {
        const px = cx + rx * (w / 2 + 1.6) + fx * (d / 2 - 1.5), pz = cz + rz * (w / 2 + 1.6) + fz * (d / 2 - 1.5);
        if (grid.free(px, pz, 2.2, 4.6, ry, 0)) {
          G.color('#cfc9bc');
          G.flatRect(px, pz, 2.6, 6, 0.01, ry);
          parkedCar(P, px, pz, ry);
          grid.mark(px, pz, 2.4, 4.6, ry, 0.2);
        }
      }
    }
    if (kind === 'park') {
      const n = Math.round((w * d) / 40);
      for (let i = 0; i < n; i++) {
        const lx = rng.range(-w / 2 + 1.5, w / 2 - 1.5), lz = rng.range(-d / 2 + 1.5, d / 2 - 1.5);
        if (Math.abs(lx) < 1.5 || Math.abs(lz) < 1.5) continue;
        const c = Math.cos(ry), s = Math.sin(ry);
        tree(cx + lx * c + lz * s, cz - lx * s + lz * c, rng.range(0.7, 1.0));
      }
      bench(cx + Math.sin(ry) * 1.6, cz + Math.cos(ry) * 1.6, ry);
    }
  }

  const kindWeights = { ...theme.kinds };
  const pickKind = (): BuildingKind => rng.weighted(kindWeights as Record<string, number>) as BuildingKind;
  const sizeFor = (kind: BuildingKind): [number, number] => {
    switch (kind) {
      case 'house': return [rng.range(7, 9.5), rng.range(7, 9)];
      case 'apartment': return [rng.range(9, 15), rng.range(9, 13)];
      case 'shop': return [rng.range(7, 12), rng.range(8, 11)];
      case 'office': return [rng.range(12, 18), rng.range(12, 16)];
      case 'tower': return [rng.range(13, 18), rng.range(13, 18)];
      case 'shophouse': return [rng.range(5, 7.5), rng.range(10, 13)];
      case 'warehouse': return [rng.range(16, 26), rng.range(12, 18)];
      case 'factory': return [rng.range(16, 22), rng.range(14, 18)];
      case 'tanks': return [rng.range(10, 16), rng.range(7, 9)];
      case 'school': return [30, 24];
      case 'park': return [rng.range(12, 18), rng.range(10, 16)];
      case 'parking': return [rng.range(14, 20), rng.range(11, 17)];
    }
    return [10, 10];
  };

  // Landmark: school next to the busiest pedestrian hotspot on school-themed levels.
  if (level.theme === 'school') {
    const hot = [...net.junctions.values()].filter((j) => (j.def.pedWeight ?? 1) >= 3)[0];
    if (hot) {
      const side = [...hot.roads.keys()][0];
      const road = hot.roads.get(side)!;
      const [dx, dz] = SIDE_DIR[side];
      const lx = -dz, lz = dx;
      for (const sgn of [1, -1]) {
        const off = road.halfWidth + SIDEWALK_W + 0.8 + 12;
        const cx = hot.x + lx * off * sgn, cz = hot.z + lz * off * sgn;
        const ry = Math.atan2(-lx * sgn, -lz * sgn);
        if (grid.free(cx, cz, 30, 24, ry, 0.2)) {
          place('school', cx, cz, 30, 24, ry);
          grid.mark(cx, cz, 30, 24, ry, 0.5);
          break;
        }
      }
    }
  }

  // Frontage placement along every road side.
  for (const road of net.roads) {
    const c = centers.get(road)!;
    const len = plen(c);
    for (const sgn of [-1, 1]) {
      const setback = road.def.noSidewalk ? 6 : road.halfWidth + SIDEWALK_W + rng.range(0.4, 1.6);
      let s = 2;
      while (s < len - 2) {
        if (!rng.chance(density + 0.15)) { s += 4; continue; }
        const kind = pickKind();
        const [w, d] = sizeFor(kind);
        const p = pointAt(c, s + w / 2);
        const rx = -p.dz * sgn, rz = p.dx * sgn; // outward from road
        const off = setback + (kind === 'house' ? rng.range(2, 4) : 0.2);
        const cx = p.x + rx * (off + d / 2), cz = p.z + rz * (off + d / 2);
        const ry = Math.atan2(-rx, -rz);
        if (grid.free(cx, cz, w, d, ry, 0.4)) {
          place(kind, cx, cz, w, d, ry);
          grid.mark(cx, cz, w, d, ry, kind === 'house' ? 1.2 : 0.5);
          s += w + rng.range(0.6, 3);
        } else s += 2;
      }
    }
  }

  // Backfill: a second row of buildings and parks behind the frontage.
  for (let i = 0; i < 260; i++) {
    const x = rng.range(slab.minX + 4, slab.maxX - 4), z = rng.range(slab.minZ + 4, slab.maxZ - 4);
    if (grid.at(x, z) !== 0) continue;
    const kind = rng.chance(0.25) ? 'park' : pickKind();
    const [w, d] = sizeFor(kind);
    const ry = rng.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]);
    if (grid.free(x, z, w, d, ry, 0.6)) {
      place(kind, x, z, w, d, ry);
      grid.mark(x, z, w, d, ry, 0.8);
    }
  }

  // Trees in leftover space.
  const treeTries = Math.round(((slab.maxX - slab.minX) * (slab.maxZ - slab.minZ)) / 30 * theme.treeDensity);
  for (let i = 0; i < treeTries; i++) {
    const x = rng.range(slab.minX + 1.5, slab.maxX - 1.5), z = rng.range(slab.minZ + 1.5, slab.maxZ - 1.5);
    if (grid.at(x, z) !== 0 || !grid.free(x, z, 2, 2, 0, 0.2)) continue;
    tree(x, z, rng.range(0.7, 1.15));
    grid.mark(x, z, 2.5, 2.5, 0, 0);
  }

  // ------------------------------------------------------------------ road mask (for x-ray cutaway of occluding buildings)
  const maskSize = 512;
  const mc = document.createElement('canvas');
  mc.width = mc.height = maskSize;
  const mg = mc.getContext('2d')!;
  const sw = slab.maxX - slab.minX, sh = slab.maxZ - slab.minZ;
  const toPx = (x: number, z: number): [number, number] => [((x - slab.minX) / sw) * maskSize, ((z - slab.minZ) / sh) * maskSize];
  mg.fillStyle = '#000';
  mg.fillRect(0, 0, maskSize, maskSize);
  mg.strokeStyle = '#fff';
  mg.fillStyle = '#fff';
  mg.lineCap = 'round';
  mg.lineJoin = 'round';
  for (const road of net.roads) {
    const c = centers.get(road)!;
    mg.lineWidth = ((road.halfWidth * 2 + 3.5) / sw) * maskSize;
    mg.beginPath();
    for (let i = 0; i < c.length; i += 2) {
      const [px, py] = toPx(c[i], c[i + 1]);
      if (i === 0) mg.moveTo(px, py); else mg.lineTo(px, py);
    }
    mg.stroke();
  }
  for (const j of net.junctions.values()) {
    if (j.kind === 'edge') continue;
    const [px, py] = toPx(j.x, j.z);
    const r = ((j.mouth + 2.5) / sw) * maskSize;
    mg.beginPath();
    mg.arc(px, py, r, 0, Math.PI * 2);
    mg.fill();
  }
  const roadMask = new THREE.CanvasTexture(mc);
  roadMask.needsUpdate = true;

  // ------------------------------------------------------------------ assemble meshes
  worldUV(G, 1 / 9);
  worldUV(R, 1 / 7);
  worldUV(W, 1 / 4);
  const group = new THREE.Group();
  group.name = 'city';
  const geos: THREE.BufferGeometry[] = [];
  const add = (mb: MeshBuilder, mat: THREE.Material, name: string, cast: boolean, receive: boolean) => {
    if (!mb.pos.length) return null;
    const g = mb.build();
    geos.push(g);
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    return mesh;
  };
  add(G, mats.ground, 'ground', false, true);
  add(R, mats.road, 'roads', false, true);
  add(K, mats.marking, 'markings', false, true);
  add(W, mats.sidewalk, 'sidewalks', true, true);
  add(B, mats.building, 'buildings', true, true);
  add(P, mats.props, 'props', true, true);
  const glow = add(L, mats.glow, 'lampGlow', false, false);
  if (glow) { glow.renderOrder = 5; glow.visible = false; }

  boxGeo.dispose();
  return {
    group, slab, lamps, chimneys, obstacles, roadMask, theme,
    dispose() {
      for (const g of geos) g.dispose();
      roadMask.dispose();
    },
  };
}

export { OPPOSITE, SIDES };
