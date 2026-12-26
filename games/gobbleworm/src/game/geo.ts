import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cache = new Map<string, THREE.BufferGeometry>();
function cached(k: string, f: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(k);
  if (!g) {
    g = f();
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv'); cache.set(k, g);
  }
  return g;
}

/** Little authoring kit: chamfered boxes, cylinders and blobs merged into one vertex-coloured mesh. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  private add(src: THREE.BufferGeometry, color: number | 'tint', x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    const g = src.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
    const n = g.attributes.position.count, c = new THREE.Color(color === 'tint' ? 0xffffff : color);
    const col = new Float32Array(n * 3), tint = new Float32Array(n).fill(color === 'tint' ? 1 : 0);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
    this.parts.push(g); return this;
  }
  /** Box resting on y. */
  box(c: number | 'tint', w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, ch = 0.07): this {
    const b = Math.min(ch, w / 3, h / 3, d / 3);
    const key = `b${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)},${b.toFixed(3)}`;
    return this.add(cached(key, () => {
      if (Math.min(w, h, d) < 0.14) return new THREE.BoxGeometry(w, h, d);
      const p: THREE.Vector3[] = [], W = w / 2, H = h / 2, D = d / 2;
      for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1])
        p.push(new THREE.Vector3(i * W, j * (H - b), k * (D - b)), new THREE.Vector3(i * (W - b), j * H, k * (D - b)), new THREE.Vector3(i * (W - b), j * (H - b), k * D));
      return new ConvexGeometry(p);
    }), c, x, y + h / 2, z, rx, ry, rz);
  }
  cyl(c: number | 'tint', rt: number, rb: number, h: number, x = 0, y = 0, z = 0, seg = 8, rx = 0, rz = 0, ry = 0): this {
    return this.add(cached(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), c, x, y + h / 2, z, rx, ry, rz);
  }
  ball(c: number | 'tint', r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, det = 1): this {
    return this.add(cached(`s${det}`, () => new THREE.IcosahedronGeometry(1, det)), c, x, y, z, 0, 0.4, 0, r * sx, r * sy, r * sz);
  }
  torus(c: number | 'tint', r: number, t: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, seg = 16): this {
    return this.add(cached(`t${r},${t},${seg}`, () => new THREE.TorusGeometry(r, t, 6, seg)), c, x, y, z, rx, ry);
  }
  /** Gable roof prism: ridge along x. */
  roof(c: number | 'tint', w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0): this {
    return this.add(cached(`r${w},${h},${d}`, () => {
      const W = w / 2, D = d / 2, e = 0.14, p: THREE.Vector3[] = [];
      for (const s of [-W, W]) p.push(new THREE.Vector3(s, 0, -D), new THREE.Vector3(s, 0, D), new THREE.Vector3(s, e, -D), new THREE.Vector3(s, e, D), new THREE.Vector3(s, h, -0.12), new THREE.Vector3(s, h, 0.12));
      return new ConvexGeometry(p);
    }), c, x, y, z, 0, ry);
  }
  build(ao = true): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    if (ao) { // cheap grounding: darken toward the base, lift the top
      g.computeBoundingBox();
      const top = Math.max(0.6, g.boundingBox!.max.y), p = g.attributes.position, c = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), k = (0.74 + 0.26 * Math.min(1, Math.max(0, y) / Math.min(1.4, top * 0.6))) * (0.96 + 0.08 * Math.min(1, y / top));
        c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
      }
    }
    this.parts = [];
    return g;
  }
}

/** One Lambert material for every prop. Only parts authored as 'tint' take the instance colour. */
export function propMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTint;')
      .replace('#include <color_vertex>', `vColor = vec4(1.0);
#ifdef USE_COLOR
vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);
#endif`);
  };
  return m;
}
