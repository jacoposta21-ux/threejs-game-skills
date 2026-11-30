// Shared world-building context and parametric building generators.
import * as THREE from 'three';
import type { PaintBuilder } from './Builder';
import type { Terrain } from './terrain';
import type { DistrictId } from './layout';
import { RestorableRegistry, type Restorable } from '../paint/Restorables';
import type { PaintObject, Surface } from '../paint/PaintAtlas';
import { buildPrototypes } from './props';
import { box, cone, cyl, gableRoof, hipRoof, M, mul } from './shapes';
import { mulberry32 } from '../util/math';
import { COLORS } from '../config/palettes';

interface Placement {
  matrix: THREE.Matrix4;
  district: DistrictId;
  tint?: THREE.Color;
  name?: string;
  area?: number;
}

export interface AnimatedHook {
  district: DistrictId;
  update: (dt: number, t: number, activity: number) => void;
}

export class WorldCtx {
  readonly protos = buildPrototypes();
  private placements = new Map<string, Placement[]>();
  readonly rand: () => number;
  readonly animated: AnimatedHook[] = [];
  readonly dynamicRoot = new THREE.Group();
  readonly interactables: { id: string; pos: THREE.Vector3; radius: number; label: string; action: () => void }[] = [];
  /** points of interest per district for ambient life */
  readonly poi: Record<string, THREE.Vector3[]> = {};

  constructor(
    readonly b: PaintBuilder,
    readonly t: Terrain,
    readonly reg: RestorableRegistry,
  ) {
    this.rand = mulberry32(1337);
  }

  h(x: number, z: number): number {
    return this.t.height(x, z);
  }

  /** Lowest/highest terrain under a rotated rectangle footprint. */
  footprint(x: number, z: number, w: number, d: number, ry: number): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const fx of [-0.5, 0, 0.5]) {
      for (const fz of [-0.5, 0, 0.5]) {
        const lx = fx * w, lz = fz * d;
        const wx = x + lx * c + lz * s;
        const wz = z - lx * s + lz * c;
        const hh = this.h(wx, wz);
        min = Math.min(min, hh);
        max = Math.max(max, hh);
      }
    }
    return { min, max };
  }

  place(proto: string, x: number, z: number, ry: number, scale: number, district: DistrictId, opts: { y?: number; tint?: THREE.ColorRepresentation; name?: string; sy?: number } = {}): void {
    const y = opts.y ?? this.h(x, z) - 0.05;
    const key = `${proto}@${district}`;
    const list = this.placements.get(key) ?? [];
    list.push({
      matrix: M(x, y, z, ry, scale, scale * (opts.sy ?? 1), scale),
      district,
      tint: opts.tint !== undefined ? new THREE.Color(opts.tint) : undefined,
      name: opts.name,
    });
    this.placements.set(key, list);
    const p = this.protos[proto];
    if (p?.collider) {
      this.b.addCollider(cyl(p.collider.r * scale, p.collider.r * scale, p.collider.h * scale, 6), M(x, y, z));
    }
  }

  /** Create instanced kinds with exact capacities and register every placement. */
  flushPlacements(root: THREE.Object3D): Restorable[] {
    const created: Restorable[] = [];
    for (const [key, list] of this.placements) {
      const [proto] = key.split('@');
      const p = this.protos[proto];
      const kind = this.reg.kind(key, p.geometry.clone(), list.length, { wind: p.wind });
      for (const pl of list) {
        const scale = new THREE.Vector3().setFromMatrixScale(pl.matrix);
        created.push(this.reg.add(kind, pl.matrix, pl.district, { area: (p.area ?? 2) * scale.x * scale.x, tint: pl.tint, name: pl.name ?? proto }));
      }
      kind.mesh.instanceMatrix.needsUpdate = true;
      kind.mesh.computeBoundingSphere();
      root.add(kind.mesh);
    }
    this.placements.clear();
    return created;
  }

  private claims: { x: number; z: number; r: number }[] = [];

  /** Reserve a circular footprint; false if it overlaps roads, water or earlier claims. */
  claim(x: number, z: number, r: number, roadClear = 1): boolean {
    for (const c of this.claims) if (Math.hypot(c.x - x, c.z - z) < c.r + r) return false;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (this.t.roadDistance(px, pz) < roadClear || this.t.waterDistance(px, pz) < 1.5 || this.h(px, pz) < 0.8) return false;
    }
    if (this.t.roadDistance(x, z) < roadClear) return false;
    this.claims.push({ x, z, r });
    return true;
  }

  forceClaim(x: number, z: number, r: number): void {
    this.claims.push({ x, z, r });
  }

  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.rand() * arr.length)];
  }

  addPoi(district: string, p: THREE.Vector3): void {
    (this.poi[district] ??= []).push(p);
  }
}

export interface HouseOpts {
  w: number;
  d: number;
  floors: number;
  floorH?: number;
  roof?: 'gable' | 'hip' | 'flat';
  roofH?: number;
  wall: string;
  roofColor: string;
  trim: string;
  door: string;
  shutter?: string | null;
  name: string;
  kind?: string;
  awning?: string;
  sign?: string;
  chimney?: boolean;
  density?: number;
  balconies?: boolean;
  frontStoreWindows?: boolean;
}

/** A detailed low-poly house: walls, roof, door, windows+shutters as separate paintable surfaces. */
export function buildHouse(ctx: WorldCtx, district: DistrictId, x: number, z: number, ry: number, o: HouseOpts): { obj: PaintObject; door: THREE.Vector3; height: number } {
  const b = ctx.b;
  const floorH = o.floorH ?? 3;
  const H = o.floors * floorH;
  const fp = ctx.footprint(x, z, o.w + 1, o.d + 1, ry);
  const base = fp.max + 0.15;
  const L = M(x, base, z, ry);
  const obj = b.object(o.name, o.kind ?? 'house', district, new THREE.Vector3(x, base + H / 2, z));
  const density = o.density ?? 7;
  const walls = b.surface(obj, 'walls', { density });
  const roof = b.surface(obj, 'roof', { density });
  const details = b.surface(obj, 'windows & shutters', { density: density + 3, complexity: 1.4 });
  const door = b.surface(obj, 'door', { density: density + 3, complexity: 1.5 });

  // foundation down to lowest ground
  const foundH = base - fp.min + 0.6;
  b.add(walls, box(o.w + 0.3, foundH, o.d + 0.3), mul(L, M(0, -foundH, 0)), '#b9a48c', { collide: true });
  b.add(walls, box(o.w, H, o.d), L, o.wall, { collide: true });
  // trim band at top of walls and between floors
  b.add(details, box(o.w + 0.16, 0.22, o.d + 0.16), mul(L, M(0, H - 0.22, 0)), o.trim);
  for (let f = 1; f < o.floors; f++) b.add(details, box(o.w + 0.1, 0.14, o.d + 0.1), mul(L, M(0, f * floorH, 0)), o.trim);

  // roof
  const roofH = o.roofH ?? Math.min(o.w, o.d) * 0.42;
  if (o.roof === 'flat') {
    b.add(roof, box(o.w + 0.3, 0.35, o.d + 0.3), mul(L, M(0, H, 0)), o.roofColor, { collide: true });
    b.add(roof, box(o.w - 0.6, 0.5, o.d - 0.6), mul(L, M(0, H + 0.35, 0)), o.roofColor);
  } else if (o.roof === 'hip') {
    b.add(roof, hipRoof(o.w, o.d, roofH), mul(L, M(0, H, 0)), o.roofColor, { collide: true });
  } else {
    const alongX = o.w >= o.d;
    const g = alongX ? gableRoof(o.w, o.d, roofH) : gableRoof(o.d, o.w, roofH);
    b.add(roof, g, mul(L, M(0, H, 0, alongX ? 0 : Math.PI / 2)), o.roofColor, { collide: true });
  }
  if (o.chimney !== false && o.roof !== 'flat') {
    b.add(roof, box(0.7, roofH + 0.8, 0.7), mul(L, M(o.w * 0.28, H, -o.d * 0.18)), '#a8574a');
  }

  // door on front (+z)
  const doorW = 1.1;
  b.add(door, box(doorW, 2.15, 0.12), mul(L, M(0, 0, o.d / 2 + 0.02)), o.door);
  b.add(details, box(doorW + 0.3, 0.16, 0.25), mul(L, M(0, 2.15, o.d / 2 + 0.05)), o.trim);
  b.add(walls, box(1.8, 0.18, 1.0), mul(L, M(0, -0.18, o.d / 2 + 0.5)), '#c9b8a0', { collide: true });

  // windows on all four sides
  const winW = 0.95, winH = 1.15;
  const sides: { len: number; off: number; rot: number }[] = [
    { len: o.w, off: o.d / 2, rot: 0 },
    { len: o.w, off: o.d / 2, rot: Math.PI },
    { len: o.d, off: o.w / 2, rot: Math.PI / 2 },
    { len: o.d, off: o.w / 2, rot: -Math.PI / 2 },
  ];
  for (let si = 0; si < 4; si++) {
    const side = sides[si];
    const count = Math.max(1, Math.floor((side.len - 1) / 2.4));
    for (let f = 0; f < o.floors; f++) {
      for (let i = 0; i < count; i++) {
        const u = (i - (count - 1) / 2) * (side.len / count);
        if (si === 0 && f === 0 && Math.abs(u) < 1.2) continue; // door
        const S = mul(L, M(0, 0, 0, side.rot));
        const y = f * floorH + 0.95;
        const storefront = o.frontStoreWindows && si === 0 && f === 0;
        const ww = storefront ? Math.min(2.2, side.len / count - 0.6) : winW;
        const wh = storefront ? 1.6 : winH;
        b.add(details, box(ww, wh, 0.08), mul(S, M(u, storefront ? 0.6 : y, side.off + 0.03)), COLORS.glass, { glow: 1 });
        b.add(details, box(ww + 0.2, 0.1, 0.22), mul(S, M(u, (storefront ? 0.6 : y) - 0.1, side.off + 0.08)), o.trim);
        if (o.shutter && !storefront) {
          b.add(details, box(0.42, winH, 0.06), mul(S, M(u - winW / 2 - 0.23, y, side.off + 0.05)), o.shutter);
          b.add(details, box(0.42, winH, 0.06), mul(S, M(u + winW / 2 + 0.23, y, side.off + 0.05)), o.shutter);
        }
        if (o.balconies && f > 0 && si === 0 && i % 2 === 0) {
          b.add(details, box(ww + 1.0, 0.12, 0.9), mul(S, M(u, f * floorH, side.off + 0.45)), o.trim);
          b.add(details, box(ww + 1.0, 0.8, 0.06), mul(S, M(u, f * floorH + 0.12, side.off + 0.88)), o.shutter ?? o.trim);
        }
      }
    }
  }
  if (o.awning) {
    const aw = new THREE.BufferGeometry();
    const hw = Math.min(o.w - 0.4, 5) / 2;
    aw.setAttribute('position', new THREE.Float32BufferAttribute([-hw, 0, 0, hw, 0, 0, hw, -0.6, 1.4, -hw, 0, 0, hw, -0.6, 1.4, -hw, -0.6, 1.4], 3));
    b.add(details, aw, mul(L, M(0, 2.9, o.d / 2)), o.awning);
  }
  if (o.sign) {
    b.add(details, box(2.4, 0.6, 0.1), mul(L, M(0, 2.55 + (o.awning ? 0.5 : 0), o.d / 2 + 0.08)), o.sign);
  }
  const doorPos = new THREE.Vector3(0, 0, o.d / 2 + 1.5).applyMatrix4(L);
  return { obj, door: doorPos, height: H + roofH };
}

/** Multi-storey city building with facade bands, window grid, roof equipment, optional setback tiers. */
export function buildTower(
  ctx: WorldCtx,
  district: DistrictId,
  x: number,
  z: number,
  ry: number,
  o: { w: number; d: number; floors: number; color: string; accent: string; glass?: boolean; tiers?: number; name: string; roofGarden?: boolean; crown?: string; density?: number },
): { obj: PaintObject; height: number; roof: Surface; topY: number } {
  const b = ctx.b;
  const floorH = 3.2;
  const fp = ctx.footprint(x, z, o.w + 1, o.d + 1, ry);
  const base = fp.max + 0.1;
  const L = M(x, base, z, ry);
  const tiers = o.tiers ?? 1;
  const obj = b.object(o.name, 'tower', district, new THREE.Vector3(x, base + (o.floors * floorH) / 2, z));
  const density = o.density ?? 4;
  const facade = b.surface(obj, 'facade', { density, complexity: 1.1 });
  const windows = b.surface(obj, 'windows', { density: density + 1, complexity: 1.2 });
  const roof = b.surface(obj, 'roof', { density });
  const foundH = base - fp.min + 0.6;
  b.add(facade, box(o.w + 0.6, foundH, o.d + 0.6), mul(L, M(0, -foundH, 0)), '#a0a0a8', { collide: true });

  let y = 0;
  let w = o.w;
  let d = o.d;
  let floorsLeft = o.floors;
  for (let t = 0; t < tiers; t++) {
    const tf = t === tiers - 1 ? floorsLeft : Math.ceil(o.floors / tiers * (t === 0 ? 1.3 : 1));
    floorsLeft -= tf;
    const th = tf * floorH;
    b.add(facade, box(w, th, d), mul(L, M(0, y, 0)), o.color, { collide: true });
    // vertical pilasters at corners
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(facade, box(0.5, th, 0.5), mul(L, M(sx * (w / 2), y, sz * (d / 2))), o.accent);
    // windows / glass bands
    for (let f = 0; f < tf; f++) {
      const fy = y + f * floorH + 0.9;
      if (o.glass) {
        b.add(windows, box(w + 0.08, 1.7, d + 0.08), mul(L, M(0, fy - 0.2, 0)), COLORS.glass, { glow: 1 });
      } else {
        for (const [len, off, rot] of [[w, d / 2, 0], [w, d / 2, Math.PI], [d, w / 2, Math.PI / 2], [d, w / 2, -Math.PI / 2]] as const) {
          const n = Math.max(1, Math.floor(len / 2.6));
          for (let i = 0; i < n; i++) {
            const u = (i - (n - 1) / 2) * (len / n);
            b.add(windows, box(1.3, 1.5, 0.08), mul(L, mul(M(0, 0, 0, rot), M(u, fy, off + 0.03))), COLORS.glass, { glow: (i + f) % 3 === 0 ? 0.6 : 1 });
          }
        }
      }
      if (f % 2 === 1) b.add(facade, box(w + 0.15, 0.18, d + 0.15), mul(L, M(0, y + f * floorH + floorH - 0.1, 0)), o.accent);
    }
    y += th;
    // tier cap
    b.add(roof, box(w + 0.3, 0.4, d + 0.3), mul(L, M(0, y, 0)), o.accent, { collide: true });
    y += 0.4;
    if (t < tiers - 1) {
      w *= 0.72;
      d *= 0.72;
    }
  }
  // roof equipment
  b.add(roof, box(w * 0.3, 1.4, d * 0.3), mul(L, M(-w * 0.2, y, -d * 0.2)), '#9aa5b4', { collide: true });
  b.add(roof, cyl(0.6, 0.6, 1.8, 8), mul(L, M(w * 0.25, y, d * 0.22)), '#c0c8d0', { collide: true });
  // parapet
  for (const [len, off, rot] of [[w, d / 2, 0], [w, d / 2, Math.PI], [d, w / 2, Math.PI / 2], [d, w / 2, -Math.PI / 2]] as const) {
    b.add(roof, box(len + 0.3, 1.0, 0.25), mul(L, mul(M(0, 0, 0, rot), M(0, y, off))), o.accent, { collide: true });
  }
  if (o.crown) {
    b.add(roof, cone(Math.min(w, d) * 0.35, 6, 4), mul(L, M(0, y, 0, Math.PI / 4)), o.crown);
    b.add(roof, cyl(0.12, 0.12, 6, 5), mul(L, M(0, y + 5, 0)), '#e0e0e0');
  }
  if (o.roofGarden) {
    const gObj = b.object(`${o.name} rooftop garden`, 'garden', district, new THREE.Vector3(x, base + y, z));
    const g = b.surface(gObj, 'garden beds', { density: 8, complexity: 1.3 });
    b.add(g, box(w * 0.5, 0.5, d * 0.25), mul(L, M(w * 0.1, y, d * 0.05)), '#7a5236');
    b.add(g, box(w * 0.48, 0.1, d * 0.23), mul(L, M(w * 0.1, y + 0.5, d * 0.05)), '#5fae4f');
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Vector3((i - 1.5) * w * 0.12 + w * 0.1, y + 0.55, d * 0.05).applyMatrix4(L);
      ctx.place(i % 2 ? 'flowerBush' : 'bush', p.x, p.z, i, 0.6, district, { y: p.y });
    }
  }
  return { obj, height: y, roof, topY: base + y };
}

/** Straight flight of steps (collidable + paintable). */
export function buildStairs(ctx: WorldCtx, surface: Surface, L: THREE.Matrix4, steps: number, rise: number, run: number, width: number, color: string): void {
  for (let i = 0; i < steps; i++) {
    ctx.b.add(surface, box(width, rise * (i + 1), run), mul(L, M(0, 0, i * run + run / 2)), color, { collide: true });
  }
}

/** Simple post-and-rail fence along a polyline (one paintable surface). */
export function buildFence(ctx: WorldCtx, surface: Surface, pts: { x: number; z: number }[], color: string, h = 1.1): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    const n = Math.max(1, Math.round(len / 2.4));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const x0 = a.x + (c.x - a.x) * t0, z0 = a.z + (c.z - a.z) * t0;
      const x1 = a.x + (c.x - a.x) * t1, z1 = a.z + (c.z - a.z) * t1;
      const y0 = ctx.h(x0, z0);
      const y1 = ctx.h(x1, z1);
      const ang = Math.atan2(x1 - x0, z1 - z0);
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      ctx.b.add(surface, box(0.14, h + 0.3, 0.14), M(x0, y0 - 0.3, z0), color, { collide: true });
      const pitch = Math.atan2(y1 - y0, segLen);
      for (const ry of [0.4, 0.8]) {
        ctx.b.add(surface, box(0.06, 0.12, segLen), M((x0 + x1) / 2, (y0 + y1) / 2 + ry * h, (z0 + z1) / 2, ang, 1, 1, 1, -pitch), color, { collide: true });
      }
    }
  }
}
