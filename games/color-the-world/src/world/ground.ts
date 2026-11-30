// Terrain chunks, roads, trails, bridges, river and lake as paintable surfaces.
import * as THREE from 'three';
import type { WorldCtx } from './kit';
import { districtAt, DISTRICT_BY_ID, LAKE, type DistrictId } from './layout';
import { inlandDistance } from './terrain';
import { PALETTES, COLORS } from '../config/palettes';
import { box, M, ribbon } from './shapes';
import { fbm, smoothstep } from '../util/math';

const CHUNK = 50;
const STEP = 2.5;

export function buildTerrain(ctx: WorldCtx): void {
  const t = ctx.t;
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  const colorAt = (x: number, z: number, y: number): THREE.Color => {
    const inland = inlandDistance(x, z);
    const slope = t.slope(x, z);
    // district ground blend
    c.setRGB(0, 0, 0);
    let wsum = 0;
    for (const id of Object.keys(DISTRICT_BY_ID) as DistrictId[]) {
      const d = DISTRICT_BY_ID[id];
      const dist = Math.hypot(x - d.center.x, z - d.center.z);
      const w = Math.exp(-((dist / (d.radius * 1.1)) ** 2) * 2) + 1e-4;
      const pal = PALETTES[id];
      const n = fbm(x * 0.06, z * 0.06, 2) * 0.5 + 0.5;
      tmp.set(pal.ground).lerp(new THREE.Color(pal.ground2), n);
      c.r += tmp.r * w;
      c.g += tmp.g * w;
      c.b += tmp.b * w;
      wsum += w;
    }
    c.multiplyScalar(1 / wsum);
    // sand near the coast
    const sandAmt = 1 - smoothstep(1.2, 2.6, y) * smoothstep(6, 18, inland);
    if (sandAmt > 0) c.lerp(tmp.set(COLORS.sand), Math.min(1, sandAmt));
    // rock on steep slopes / high ground
    const rockAmt = Math.max(smoothstep(0.55, 1.0, slope), smoothstep(34, 50, y) * 0.85);
    if (rockAmt > 0) c.lerp(tmp.set(y > 50 ? '#b8b0a6' : COLORS.rock), rockAmt);
    // river banks: darker moist soil
    const wd = t.waterDistance(x, z);
    if (wd < 3 && wd > -1) c.lerp(tmp.set('#7a8f5a'), 0.4 * (1 - wd / 3));
    // village plaza cobbles
    const plaza = Math.hypot(x - 0, z - 20);
    if (plaza < 16) c.lerp(tmp.set(COLORS.cobble), 1 - smoothstep(13, 16, plaza));
    return c;
  };

  for (let cz = -200; cz < 200; cz += CHUNK) {
    for (let cx = -200; cx < 200; cx += CHUNK) {
      const pos: number[] = [];
      const col: number[] = [];
      const n = CHUNK / STEP;
      for (let iz = 0; iz < n; iz++) {
        for (let ix = 0; ix < n; ix++) {
          const x0 = cx + ix * STEP, z0 = cz + iz * STEP;
          const x1 = x0 + STEP, z1 = z0 + STEP;
          const quads: [number, number][][] = (ix + iz) % 2 === 0
            ? [[[x0, z0], [x0, z1], [x1, z0]], [[x1, z0], [x0, z1], [x1, z1]]]
            : [[[x0, z0], [x0, z1], [x1, z1]], [[x0, z0], [x1, z1], [x1, z0]]];
          for (const tri of quads) {
            const ys = tri.map(([x, z]) => t.height(x, z));
            if (ys[0] < -1.2 && ys[1] < -1.2 && ys[2] < -1.2) continue;
            for (let k = 0; k < 3; k++) {
              pos.push(tri[k][0], ys[k], tri[k][1]);
              const cc = colorAt(tri[k][0], tri[k][1], ys[k]);
              col.push(cc.r, cc.g, cc.b);
            }
          }
        }
      }
      if (pos.length === 0) continue;
      const center = { x: cx + CHUNK / 2, z: cz + CHUNK / 2 };
      const d = districtAt(center.x, center.z);
      const obj = ctx.b.object(`Terrain ${cx},${cz}`, 'terrain', d.id, new THREE.Vector3(center.x, t.height(center.x, center.z), center.z));
      const s = ctx.b.surface(obj, 'ground', { density: 1.6, planarY: true, weight: 0.22, complexity: 0.6 });
      ctx.b.addTriangles(s, new Float32Array(pos), '#ffffff', { vcol: new Float32Array(col) });
    }
  }
}

export function buildRoads(ctx: WorldCtx): void {
  const t = ctx.t;
  for (const road of t.roads) {
    const def = road.def;
    const pts = road.points;
    // per-point deck height & bridge detection
    const ys = pts.map((p, i) => Math.max(road.heights[i], t.height(p.x, p.z)) + 0.07);
    const inWater = pts.map((p) => t.waterDistance(p.x, p.z) < 1.5);
    const bridges: { from: number; to: number; y: number }[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (!inWater[i]) continue;
      let j = i;
      while (j < pts.length && inWater[j]) j++;
      const from = Math.max(0, i - 3);
      const to = Math.min(pts.length - 1, j + 2);
      let water = -10;
      for (let k = i; k < j; k++) water = Math.max(water, waterLevelAt(ctx, pts[k].x, pts[k].z));
      const y = Math.max(ys[from], ys[to], water + 1.6);
      bridges.push({ from, to, y });
      for (let k = from; k <= to; k++) {
        const e = Math.min(k - from, to - k);
        const ramp = smoothstep(0, 2.5, e);
        ys[k] = ys[k] + (y - ys[k]) * ramp;
      }
      i = j;
    }
    const district = districtAt(pts[Math.floor(pts.length / 2)].x, pts[Math.floor(pts.length / 2)].z).id;
    const obj = ctx.b.object(def.kind === 'path' ? `Trail ${def.id}` : `Road ${def.id}`, 'road', district, new THREE.Vector3(pts[0].x, ys[0], pts[0].z));
    const color = def.kind === 'asphalt' ? COLORS.asphalt : def.kind === 'cobble' ? COLORS.cobble : def.kind === 'dirt' ? COLORS.dirt : COLORS.path;
    const segLen = 12; // points per surface (2 m spacing → 24 m)
    for (let s0 = 0; s0 < pts.length - 1; s0 += segLen) {
      const s1 = Math.min(pts.length - 1, s0 + segLen);
      const seg = [];
      for (let k = s0; k <= s1; k++) seg.push({ x: pts[k].x, y: ys[k], z: pts[k].z });
      const mid = seg[Math.floor(seg.length / 2)];
      const sd = districtAt(mid.x, mid.z).id;
      const surfObj = sd === district ? obj : ctx.b.object(obj.name, 'road', sd, new THREE.Vector3(mid.x, mid.y, mid.z));
      const surf = ctx.b.surface(surfObj, 'road', { density: 3, planarY: true, weight: 0.6, complexity: 0.8 });
      ctx.b.addTriangles(surf, ribbon(seg, def.width), color);
      // curbs/edges
      if (def.kind === 'asphalt' || def.kind === 'cobble') {
        const edge = seg.map((p) => ({ ...p, y: p.y + 0.012 }));
        ctx.b.addTriangles(surf, ribbon(edge, def.width + 0.6), def.kind === 'asphalt' ? '#b8b4a8' : '#a88a66');
      }
      if (def.kind === 'asphalt') {
        // dashed centre line
        for (let k = 0; k < seg.length - 1; k += 2) {
          const a = seg[k], b2 = seg[k + 1];
          ctx.b.addTriangles(surf, ribbon([{ x: a.x, y: a.y + 0.02, z: a.z }, { x: (a.x + b2.x) / 2, y: (a.y + b2.y) / 2 + 0.02, z: (a.z + b2.z) / 2 }], 0.18), COLORS.lane);
        }
      }
    }
    // bridges
    for (const br of bridges) {
      const a = pts[br.from], b2 = pts[br.to];
      const mid = { x: (a.x + b2.x) / 2, z: (a.z + b2.z) / 2 };
      const bd = districtAt(mid.x, mid.z).id;
      const bObj = ctx.b.object('Stone bridge', 'bridge', bd, new THREE.Vector3(mid.x, br.y, mid.z));
      const deck = ctx.b.surface(bObj, 'deck & arches', { density: 5, complexity: 1.2 });
      const rails = ctx.b.surface(bObj, 'railings', { density: 7, complexity: 1.3 });
      for (let k = br.from; k < br.to; k++) {
        const p = pts[k], q = pts[k + 1];
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        const ang = Math.atan2(q.x - p.x, q.z - p.z);
        const y0 = ys[k], y1 = ys[k + 1];
        const pitch = Math.atan2(y1 - y0, len);
        const cx = (p.x + q.x) / 2, cz = (p.z + q.z) / 2, cy = (y0 + y1) / 2;
        ctx.b.add(deck, box(def.width + 1.2, 0.5, len + 0.05), M(cx, cy - 0.55, cz - 0, ang, 1, 1, 1, -pitch), '#c9b8a0', { collide: true });
        for (const side of [-1, 1]) {
          const ox = Math.cos(ang) * side * (def.width / 2 + 0.45);
          const oz = -Math.sin(ang) * side * (def.width / 2 + 0.45);
          ctx.b.add(rails, box(0.3, 0.9, len + 0.05), M(cx + ox, cy - 0.05, cz + oz, ang, 1, 1, 1, -pitch), '#e6d8c0', { collide: true });
        }
      }
      // arch piers in the water
      const wl = waterLevelAt(ctx, mid.x, mid.z);
      ctx.b.add(deck, box(def.width + 1.2, br.y - wl + 0.5, 1.6), M(mid.x, wl - 1.2, mid.z, Math.atan2(b2.x - a.x, b2.z - a.z)), '#b5a48c', { collide: true });
    }
  }
}

function waterLevelAt(ctx: WorldCtx, x: number, z: number): number {
  let best = -10;
  for (const r of ctx.t.rivers) {
    for (let i = 0; i < r.points.length; i++) {
      const p = r.points[i];
      if (Math.abs(p.x - x) < 8 && Math.abs(p.z - z) < 8) best = Math.max(best, r.heights[i]);
    }
  }
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 2) best = Math.max(best, ctx.t.lakeLevel);
  return best;
}

export function buildWater(ctx: WorldCtx): void {
  const t = ctx.t;
  for (let ri = 0; ri < t.rivers.length; ri++) {
    const r = t.rivers[ri];
    const segLen = 15;
    for (let s0 = 0; s0 < r.points.length - 1; s0 += segLen) {
      const s1 = Math.min(r.points.length - 1, s0 + segLen);
      const seg = [];
      for (let k = s0; k <= s1; k++) seg.push({ x: r.points[k].x, y: r.heights[k] - 0.05, z: r.points[k].z });
      const mid = seg[Math.floor(seg.length / 2)];
      if (mid.y < -0.6 && inlandDistance(mid.x, mid.z) < -4) continue;
      const d = districtAt(mid.x, mid.z).id;
      const obj = ctx.b.object('River', 'water', d, new THREE.Vector3(mid.x, mid.y, mid.z));
      const s = ctx.b.surface(obj, 'river water', { density: 1.2, planarY: true, weight: 0.5, complexity: 0.9 });
      ctx.b.addTriangles(s, ribbon(seg, r.width + 2.5), COLORS.water, { layer: 'water' });
    }
  }
  // lake
  const obj = ctx.b.object('Mirror Lake', 'water', 'forest', new THREE.Vector3(LAKE.x, t.lakeLevel, LAKE.z));
  const s = ctx.b.surface(obj, 'lake water', { density: 1.2, planarY: true, weight: 0.5, complexity: 0.9 });
  const pos: number[] = [];
  const seg = 28;
  const R = LAKE.radius + 2;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    pos.push(LAKE.x, t.lakeLevel, LAKE.z);
    pos.push(LAKE.x + Math.cos(a1) * R, t.lakeLevel, LAKE.z + (Math.sin(a1) * R) / 1.15);
    pos.push(LAKE.x + Math.cos(a0) * R, t.lakeLevel, LAKE.z + (Math.sin(a0) * R) / 1.15);
  }
  ctx.b.addTriangles(s, new Float32Array(pos), '#46b8c8', { layer: 'water' });
  // lilies and reeds
  for (let i = 0; i < 14; i++) {
    const a = ctx.rand() * Math.PI * 2;
    const rr = LAKE.radius * (0.5 + ctx.rand() * 0.4);
    ctx.place('waterLily', LAKE.x + Math.cos(a) * rr, LAKE.z + Math.sin(a) * rr / 1.15, a, 1 + ctx.rand() * 0.5, 'forest', { y: t.lakeLevel + 0.03 });
  }
  for (let i = 0; i < 20; i++) {
    const a = ctx.rand() * Math.PI * 2;
    const rr = LAKE.radius + 1 + ctx.rand() * 2;
    const x = LAKE.x + Math.cos(a) * rr, z = LAKE.z + Math.sin(a) * rr / 1.15;
    ctx.place('reeds', x, z, a, 1, 'forest');
  }
}
