// Lightweight 2D (x,z ground plane) math used by the simulation. No Three.js dependency
// so the simulation can run headless in unit tests.

export type Side = 'N' | 'E' | 'S' | 'W';
export const SIDES: Side[] = ['N', 'E', 'S', 'W'];
export const SIDE_DIR: Record<Side, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export const OPPOSITE: Record<Side, Side> = { N: 'S', S: 'N', E: 'W', W: 'E' };

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (t: number) => t * t * (3 - 2 * t);

export function angleLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Heading convention: angle = atan2(dx, dz); heading 0 faces +z. Matches Object3D.rotation.y. */
export const headingOf = (dx: number, dz: number) => Math.atan2(dx, dz);

/** Sample a cubic bezier into a flat [x0,z0,x1,z1,...] array. */
export function sampleBezier(
  p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], segments: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push(a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]);
  }
  return out;
}

/** Smooth connection curve between a point+heading and a point+heading. */
export function connectCurve(
  sx: number, sz: number, sdx: number, sdz: number, ex: number, ez: number, edx: number, edz: number, minSegments = 2,
): number[] {
  const dist = Math.hypot(ex - sx, ez - sz);
  const dot = sdx * edx + sdz * edz;
  // Straight if aligned and colinear.
  const cross = (ex - sx) * sdz - (ez - sz) * sdx;
  if (dot > 0.999 && Math.abs(cross) < 0.05) return [sx, sz, ex, ez];
  const k = dist * (dot < -0.5 ? 0.75 : 0.42);
  const segs = Math.max(minSegments, Math.ceil(dist / 1.2));
  return sampleBezier([sx, sz], [sx + sdx * k, sz + sdz * k], [ex - edx * k, ez - edz * k], [ex, ez], segs);
}

/** Offset a polyline to the right of travel by `off` meters. Right of (dx,dz) is (-dz, dx). */
export function offsetPolyline(pts: number[], off: number): number[] {
  const n = pts.length / 2;
  const out: number[] = new Array(pts.length);
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
    let dx = pts[i1 * 2] - pts[i0 * 2];
    let dz = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    out[i * 2] = pts[i * 2] - dz * off;
    out[i * 2 + 1] = pts[i * 2 + 1] + dx * off;
  }
  return out;
}

export function reversePolyline(pts: number[]): number[] {
  const out: number[] = [];
  for (let i = pts.length / 2 - 1; i >= 0; i--) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

/** Arc samples (x,z) around center; angle phi: x = cx + r cos(phi), z = cz + r sin(phi). */
export function sampleArc(cx: number, cz: number, r: number, a0: number, a1: number, segLen = 1.5): number[] {
  const len = Math.abs(a1 - a0) * r;
  const segs = Math.max(2, Math.ceil(len / segLen));
  const out: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + (a1 - a0) * (i / segs);
    out.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
  }
  return out;
}

export function polylineLength(pts: number[]): number {
  let l = 0;
  for (let i = 2; i < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return l;
}

/** Segment intersection; returns t along first segment and u along second, or null. */
export function segIntersect(
  ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number,
): [number, number] | null {
  const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz;
  const den = rX * sZ - rZ * sX;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / den;
  const u = ((cx - ax) * rZ - (cz - az) * rX) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [t, u];
}

/** 2D oriented-box overlap (SAT). Boxes given by center, heading, half length (along heading) and half width. */
export function obbOverlap(
  ax: number, az: number, ah: number, al: number, aw: number,
  bx: number, bz: number, bh: number, bl: number, bw: number,
): boolean {
  const axs = [Math.sin(ah), Math.cos(ah), Math.cos(ah), -Math.sin(ah), Math.sin(bh), Math.cos(bh), Math.cos(bh), -Math.sin(bh)];
  const dx = bx - ax, dz = bz - az;
  for (let i = 0; i < 4; i++) {
    const nx = axs[i * 2], nz = axs[i * 2 + 1];
    const projA = Math.abs(al * (Math.sin(ah) * nx + Math.cos(ah) * nz)) + Math.abs(aw * (Math.cos(ah) * nx - Math.sin(ah) * nz));
    const projB = Math.abs(bl * (Math.sin(bh) * nx + Math.cos(bh) * nz)) + Math.abs(bw * (Math.cos(bh) * nx - Math.sin(bh) * nz));
    if (Math.abs(dx * nx + dz * nz) > projA + projB) return false;
  }
  return true;
}

export class Rng {
  private s: number;
  constructor(seed = 1) { this.s = seed >>> 0; }
  seed(seed: number) { this.s = seed >>> 0; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number) { return this.next() < p; }
  weighted<T extends string>(w: Partial<Record<T, number>>): T {
    let total = 0;
    for (const k in w) total += w[k] ?? 0;
    let r = this.next() * total;
    for (const k in w) { r -= w[k] ?? 0; if (r <= 0) return k; }
    return Object.keys(w)[0] as T;
  }
}
