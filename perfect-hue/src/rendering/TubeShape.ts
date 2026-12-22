import * as THREE from 'three';

/**
 * Tube geometry + liquid volume tables.
 *
 * A tube is a lathe profile. Its liquid is rendered by clipping the inner volume
 * with a gravity-horizontal plane. To place that plane correctly for any fill and
 * any tilt we precompute, per shape, a cloud of points uniformly filling the inner
 * volume and, for a table of tilt angles, the sorted heights of those points along
 * world-up. The fill plane for fraction f is then simply the f-quantile — exact
 * volume conservation for any profile, at the cost of one table lookup per frame.
 */

export type ShapeId = 'classic' | 'slim' | 'round' | 'beaker' | 'jar' | 'vessel' | 'testtube' | 'mixbeaker';

export interface ShapeSpec {
  id: ShapeId;
  name: string;
  radius: number; // outer radius
  thickness: number;
  bottom: 'round' | 'flat';
  cornerRadius: number; // for flat bottoms
  lipFlare: number;
  /** World height of one liquid unit (defaults to UNIT_HEIGHT): squat jars use less. */
  unitHeight?: number;
  headroom?: number;
  /** Glass floor thickness (defaults to the wall thickness): heavy-bottomed jars. */
  base?: number;
  /** Pouring spout on the rim (vessel): angle around the axis (rad), size. */
  spout?: { angle: number; size: number };
}

export const SHAPES: Record<ShapeId, ShapeSpec> = {
  classic: { id: 'classic', name: 'Classic Tube', radius: 0.34, thickness: 0.035, bottom: 'round', cornerRadius: 0, lipFlare: 0.04 },
  slim: { id: 'slim', name: 'Slim Vial', radius: 0.29, thickness: 0.03, bottom: 'round', cornerRadius: 0, lipFlare: 0.025 },
  round: { id: 'round', name: 'Rounded Vial', radius: 0.36, thickness: 0.04, bottom: 'flat', cornerRadius: 0.16, lipFlare: 0.05 },
  beaker: { id: 'beaker', name: 'Lab Beaker', radius: 0.4, thickness: 0.035, bottom: 'flat', cornerRadius: 0.07, lipFlare: 0.07 },
  // Atelier: squat pigment jars on the rack and a wide glass mixing vessel.
  jar: { id: 'jar', name: 'Pigment Jar', radius: 0.47, thickness: 0.055, bottom: 'flat', cornerRadius: 0.16, lipFlare: 0.06, unitHeight: 0.092, headroom: 0.17, base: 0.12 },
  // Atelier station: tall open test tubes standing in a wooden rack, and a wide, low
  // mixing beaker with a pouring lip in front of it.
  testtube: { id: 'testtube', name: 'Test Tube', radius: 0.25, thickness: 0.022, bottom: 'round', cornerRadius: 0, lipFlare: 0.035, unitHeight: 0.15, headroom: 1.45 },
  mixbeaker: { id: 'mixbeaker', name: 'Mixing Beaker', radius: 0.86, thickness: 0.04, bottom: 'flat', cornerRadius: 0.12, lipFlare: 0.05, unitHeight: 0.058, headroom: 0.34, base: 0.09, spout: { angle: 0.45, size: 0.22 } },
  vessel: { id: 'vessel', name: 'Mixing Vessel', radius: 0.62, thickness: 0.05, bottom: 'flat', cornerRadius: 0.14, lipFlare: 0.08, unitHeight: 0.105, headroom: 0.26, base: 0.1, spout: { angle: Math.PI * 0.9, size: 0.2 } },
};

export const UNIT_HEIGHT = 0.21; // world height of one liquid unit in the cylindrical part
const HEADROOM = 0.32; // empty glass above the max fill line

export interface TubeShape {
  key: string;
  spec: ShapeSpec;
  capacity: number;
  innerRadius: number;
  height: number; // total outer height (bottom at y=0)
  maxFillY: number; // y of the capacity line (untilted)
  outer: THREE.LatheGeometry;
  inner: THREE.LatheGeometry;
  liquid: THREE.LatheGeometry;
  rim: THREE.TorusGeometry;
  markHeights: number[]; // y for each whole unit 1..capacity
  /** Fraction of the inner volume (to the rim) under the capacity line. */
  capFraction: number;
  table: Float32Array[]; // per angle step, sorted projected heights
  angleStep: number;
}

const SAMPLES = 2400;
const ANGLE_STEP_DEG = 5;
const ANGLE_STEPS = 36; // 0..175°

function profile(spec: ShapeSpec, r: number, height: number, segments = 14): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  if (spec.bottom === 'round') {
    for (let i = 0; i <= segments; i++) {
      const a = (-Math.PI / 2) + (i / segments) * (Math.PI / 2);
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * r), r + Math.sin(a) * r));
    }
  } else {
    const c = Math.min(spec.cornerRadius, r * 0.9);
    pts.push(new THREE.Vector2(0.0001, 0));
    for (let i = 0; i <= segments; i++) {
      const a = (-Math.PI / 2) + (i / segments) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, c + Math.sin(a) * c));
    }
  }
  // Extra rings near the top so a spout can bend the lip smoothly.
  const y0 = pts[pts.length - 1].y;
  for (const f of [0.55, 0.78, 0.88, 0.94, 0.98]) { const y = height - (height - y0) * (1 - f); if (y > y0 + 0.01) pts.push(new THREE.Vector2(r, y)); }
  pts.push(new THREE.Vector2(r, height));
  return pts;
}

/** Radius of the inner profile at height y (for sampling the volume). */
function innerRadiusAt(spec: ShapeSpec, r: number, y: number): number {
  if (y < 0) return 0;
  if (spec.bottom === 'round') {
    if (y >= r) return r;
    const d = r - y;
    return Math.sqrt(Math.max(0, r * r - d * d));
  }
  const c = Math.min(spec.cornerRadius, r * 0.9);
  if (y >= c) return r;
  const d = c - y;
  return r - c + Math.sqrt(Math.max(0, c * c - d * d));
}

/** Deterministic low-discrepancy sequence (no Math.random in render setup). */
function halton(i: number, b: number): number {
  let f = 1, r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
}

/**
 * Pull the top of the glass out and up around one angle into a pouring lip.
 * Only the upper band moves, far above any liquid, so volume tables are unaffected.
 */
function addSpout(g: THREE.BufferGeometry, sp: { angle: number; size: number }, height: number, R: number): void {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const band = THREE.MathUtils.smoothstep(y, height - R * 0.45, height + 0.05);
    if (band <= 0) continue;
    let d = Math.atan2(z, x) - sp.angle;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const w = Math.exp(-(d * d) / 0.09) * band;
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const k = (r + w * sp.size) / r;
    p.setXYZ(i, x * k, y + w * sp.size * 0.35, z * k);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}

const cache = new Map<string, TubeShape>();

export function getTubeShape(id: ShapeId, capacity: number): TubeShape {
  const key = `${id}:${capacity}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spec = SHAPES[id];
  const R = spec.radius;
  const ri = R - spec.thickness;
  // Height so that the cylindrical part above the bottom holds `capacity` units
  // with the same unit height in every tube (bottoms hold a little more).
  const base = spec.base ?? spec.thickness;
  const bottomH = spec.bottom === 'round' ? ri : Math.min(spec.cornerRadius, ri * 0.9);
  const maxFillY = base + bottomH + capacity * (spec.unitHeight ?? UNIT_HEIGHT) - bottomH * 0.55;
  const height = maxFillY + (spec.headroom ?? HEADROOM);

  const outer = new THREE.LatheGeometry(profile(spec, R, height), 40);
  const innerPts = profile(spec, ri, height).map((p) => new THREE.Vector2(p.x, p.y + base));
  innerPts[innerPts.length - 1].y = height;
  const inner = new THREE.LatheGeometry(innerPts, 40);
  const liquidPts = profile(spec, ri - 0.004, height - base).map((p) => new THREE.Vector2(p.x, p.y + base + 0.002));
  const liquid = new THREE.LatheGeometry(liquidPts, 32);
  const rim = new THREE.TorusGeometry(R - spec.thickness * 0.5 + spec.lipFlare * 0.3, spec.thickness * 0.75 + spec.lipFlare * 0.25, 10, 40);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, height, 0);
  if (spec.spout) for (const g of [outer, inner, rim]) addSpout(g, spec.spout, height, R);

  // Volume samples inside the inner cavity (local coords, bottom at y=0).
  const pts: number[] = [];
  let tries = 0;
  const yMin = base, yMax = height;
  while (pts.length < SAMPLES * 2 && tries < SAMPLES * 20) {
    tries++;
    const u = halton(tries, 2), v = halton(tries, 3), w = halton(tries, 5);
    const x = (u * 2 - 1) * ri, z = (v * 2 - 1) * ri, y = yMin + w * (yMax - yMin);
    const rr = innerRadiusAt(spec, ri, y - base);
    if (x * x + z * z <= rr * rr) pts.push(x, y);
    // z only matters for the radius test: rotation is about Z so heights use x,y.
  }
  const n = pts.length / 2;
  let under = 0;
  for (let i = 0; i < n; i++) if (pts[i * 2 + 1] <= maxFillY) under++;
  const capFraction = under / n;

  const table: Float32Array[] = [];
  for (let a = 0; a < ANGLE_STEPS; a++) {
    const th = (a * ANGLE_STEP_DEG * Math.PI) / 180;
    // World up expressed in tube-local coords for a rotation of -th about Z
    // (tube tipping toward +x): up_local = (sin th, cos th).
    const sx = Math.sin(th), cy = Math.cos(th);
    const arr = new Float32Array(n);
    for (let i = 0; i < n; i++) arr[i] = pts[i * 2] * sx + pts[i * 2 + 1] * cy;
    arr.sort();
    table.push(arr);
  }

  const markHeights: number[] = [];
  for (let k = 1; k <= capacity; k++) markHeights.push(levelAt(table, n, 0, (k / capacity) * capFraction));

  const shape: TubeShape = { key, spec, capacity, innerRadius: ri, height, maxFillY, outer, inner, liquid, rim, markHeights, capFraction, table, angleStep: ANGLE_STEP_DEG };
  cache.set(key, shape);
  return shape;
}

function levelAt(table: Float32Array[], n: number, angleIdx: number, f: number): number {
  const arr = table[angleIdx];
  if (f <= 0) return arr[0] - 0.02;
  const idx = Math.min(n - 1, Math.max(0, f * (n - 1)));
  const i0 = Math.floor(idx), t = idx - i0;
  return arr[i0] * (1 - t) + arr[Math.min(n - 1, i0 + 1)] * t;
}

/**
 * Plane offset d (local) such that the volume under dot(p, up_local) <= d equals
 * `units` of liquid, for a tube tipped by `tilt` radians (positive tips toward +x).
 */
export function fillPlane(shape: TubeShape, units: number, tilt: number): number {
  const f = Math.max(0, Math.min(1, (units / shape.capacity) * shape.capFraction));
  const deg = (Math.abs(tilt) * 180) / Math.PI;
  const a = Math.min(ANGLE_STEPS - 1.001, deg / shape.angleStep);
  const a0 = Math.floor(a), t = a - a0;
  const n = shape.table[0].length;
  const d0 = levelAt(shape.table, n, a0, f), d1 = levelAt(shape.table, n, a0 + 1, f);
  return d0 * (1 - t) + d1 * t;
}

/** Smallest tilt (radians) at which liquid of `units` reaches the lip. */
export function pourTilt(shape: TubeShape, units: number): number {
  for (let deg = 40; deg <= 150; deg += 2) {
    const th = (deg * Math.PI) / 180;
    const d = fillPlane(shape, units, th);
    // Lowest lip point (down-hill side) projected on world-up. The sample cloud is
    // mirror-symmetric in x, so the table serves both tilt directions.
    const lip = shape.height * Math.cos(th) - shape.innerRadius * Math.sin(th);
    if (d >= lip - 0.03) return th;
  }
  return (150 * Math.PI) / 180;
}
