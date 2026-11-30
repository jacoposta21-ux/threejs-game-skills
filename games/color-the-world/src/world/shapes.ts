// Low-poly geometry helpers. All return BufferGeometry with the base at y=0 unless noted.
import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Compose a transform: position, yaw (and optional pitch/roll), scale. */
export function M(x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  _p.set(x, y, z);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

export function mul(a: THREE.Matrix4, b: THREE.Matrix4): THREE.Matrix4 {
  return new THREE.Matrix4().multiplyMatrices(a, b);
}

/** Remove triangles facing straight down (hidden undersides waste atlas space). */
export function dropBottom(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const out: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
    if (n.y < -0.95) continue;
    out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  if (src !== g) src.dispose();
  return geo;
}

const boxCache = new Map<string, THREE.BufferGeometry>();
/** Box with base at y=0, no bottom face. */
export function box(w: number, h: number, d: number, keepBottom = false): THREE.BufferGeometry {
  const key = `${w}|${h}|${d}|${keepBottom}`;
  const hit = boxCache.get(key);
  if (hit) return hit;
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  const r = keepBottom ? g.toNonIndexed() : dropBottom(g);
  boxCache.set(key, r);
  return r;
}

export function cyl(rTop: number, rBot: number, h: number, seg = 8, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  g.translate(0, h / 2, 0);
  return dropBottom(g);
}

export function cone(r: number, h: number, seg = 8): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg, 1);
  g.translate(0, h / 2, 0);
  return dropBottom(g);
}

export function sphere(r: number, wSeg = 7, hSeg = 5): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, wSeg, hSeg);
  return g.toNonIndexed();
}

export function ico(r: number, detail = 0): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(r, detail);
}

/** Gable roof: ridge along X. Width w (x), depth d (z), height h, overhang o. Base at y=0. */
export function gableRoof(w: number, d: number, h: number, o = 0.4): THREE.BufferGeometry {
  const hw = w / 2 + o;
  const hd = d / 2 + o;
  const v = [
    // front slope (+z)
    -hw, 0, hd, hw, 0, hd, hw, h, 0,
    -hw, 0, hd, hw, h, 0, -hw, h, 0,
    // back slope (-z)
    hw, 0, -hd, -hw, 0, -hd, -hw, h, 0,
    hw, 0, -hd, -hw, h, 0, hw, h, 0,
    // gables
    -hw + o, 0, hd - o, -hw + o, h, 0, -hw + o, 0, -hd + o,
    hw - o, 0, -hd + o, hw - o, h, 0, hw - o, 0, hd - o,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}

/** Four-sided hip/pyramid roof. */
export function hipRoof(w: number, d: number, h: number, o = 0.35, ridge = 0.35): THREE.BufferGeometry {
  const hw = w / 2 + o;
  const hd = d / 2 + o;
  const rx = Math.max(0, hw * ridge);
  const v = [
    -hw, 0, hd, hw, 0, hd, rx, h, 0,
    -hw, 0, hd, rx, h, 0, -rx, h, 0,
    hw, 0, -hd, -hw, 0, -hd, -rx, h, 0,
    hw, 0, -hd, -rx, h, 0, rx, h, 0,
    hw, 0, hd, hw, 0, -hd, rx, h, 0,
    -hw, 0, -hd, -hw, 0, hd, -rx, h, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}

/** Flat ring (annulus) lying in XZ, facing up, at y. */
export function ring(rIn: number, rOut: number, seg = 16, y = 0): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(rIn, rOut, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g.toNonIndexed();
}

export function disk(r: number, seg = 16, y = 0): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g.toNonIndexed();
}

/** Horizontal quad in XZ centred at origin. */
export function quad(w: number, d: number, y = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g.toNonIndexed();
}

/** Irregular low-poly rock. */
export function rock(seed: number, r = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const offsets = new Map<string, number>();
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s & 0xffff) / 0xffff;
  };
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let f = offsets.get(key);
    if (f === undefined) {
      f = 0.75 + rnd() * 0.45;
      offsets.set(key, f);
    }
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f * 0.72, pos.getZ(i) * f);
  }
  g.translate(0, r * 0.35, 0);
  return g;
}

/** Ribbon along a list of (x,y,z) points, width w, lying flat. Returns world-space triangle soup. */
export function ribbon(points: { x: number; y: number; z: number }[], w: number, closed = false): Float32Array {
  const out: number[] = [];
  const n = points.length;
  const left: THREE.Vector3[] = [];
  const right: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    left.push(new THREE.Vector3(p.x - dz * w / 2, p.y, p.z + dx * w / 2));
    right.push(new THREE.Vector3(p.x + dz * w / 2, p.y, p.z - dx * w / 2));
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const a = left[i], b = right[i], c = left[j], d = right[j];
    out.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
    out.push(b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
  }
  return new Float32Array(out);
}

export function geoToArray(g: THREE.BufferGeometry, m?: THREE.Matrix4): Float32Array {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (m) v.applyMatrix4(m);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  return out;
}
