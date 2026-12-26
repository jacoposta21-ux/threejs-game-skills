import * as THREE from 'three';
import { createRng } from '../sim/rng';

export interface PartOpts {
  /** Rotation in radians, applied before the offset. */
  r?: [number, number, number];
  /** Extra scale. */
  s?: [number, number, number];
  /** 0..1 self-illumination (windows, lava, signs). */
  glow?: number;
  /** Per-face brightness noise. */
  jitter?: number;
  /** Displace vertices, for rocks and snow. */
  lump?: number;
}

const tmpColor = new THREE.Color();
const cache = new Map<string, THREE.BufferGeometry>();
function base(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = make();
    if (g.index) g = g.toNonIndexed();
    cache.set(key, g);
  }
  return g;
}

/** Composes many coloured primitives into one flat-shaded, vertex-coloured geometry. */
export class Kit {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly glow: number[] = [];
  private readonly rng = createRng(7);
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  add(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, o: PartOpts = {}): this {
    const p = geo.getAttribute('position');
    this.e.set(...(o.r ?? [0, 0, 0]));
    this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e), new THREE.Vector3(...(o.s ?? [1, 1, 1])));
    tmpColor.set(color);
    const j = o.jitter ?? 0.05;
    const lump = o.lump ?? 0;
    for (let i = 0; i < p.count; i += 1) {
      this.v.fromBufferAttribute(p, i);
      if (lump) {
        // Hash on position so shared corners move together.
        const h = Math.sin(this.v.x * 12.7 + this.v.y * 47.1 + this.v.z * 91.3) * 9437.3;
        this.v.multiplyScalar(1 + (h - Math.floor(h) - 0.5) * lump);
      }
      this.v.applyMatrix4(this.m);
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.glow.push(o.glow ?? 0);
    }
    for (let f = 0; f < p.count / 3; f += 1) {
      const k = 1 + (this.rng() - 0.5) * 2 * j;
      for (let i = 0; i < 3; i += 1) this.col.push(tmpColor.r * k, tmpColor.g * k, tmpColor.b * k);
    }
    return this;
  }

  /** Box whose y is its base, not its centre. */
  box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, o: PartOpts = {}): this {
    return this.add(base('box', () => new THREE.BoxGeometry(1, 1, 1)), color, x, y + h / 2, z, { ...o, s: [w, h, d] });
  }

  cyl(rTop: number, rBot: number, h: number, seg: number, color: string, x = 0, y = 0, z = 0, o: PartOpts = {}): this {
    const ratio = Math.round((rTop / rBot) * 100) / 100;
    const g = base(`cyl${seg}:${ratio}`, () => new THREE.CylinderGeometry(ratio, 1, 1, seg));
    const s = o.s ?? [1, 1, 1];
    return this.add(g, color, x, o.r ? y : y + h / 2, z, { ...o, s: [rBot * s[0], h * s[1], rBot * s[2]] });
  }

  cone(r: number, h: number, seg: number, color: string, x = 0, y = 0, z = 0, o: PartOpts = {}): this {
    return this.add(base(`cone${seg}`, () => new THREE.ConeGeometry(1, 1, seg)), color, x, o.r ? y : y + h / 2, z, { ...o, s: [r, h, r] });
  }

  ico(r: number, detail: number, color: string, x = 0, y = 0, z = 0, o: PartOpts = {}): this {
    const s = o.s ?? [1, 1, 1];
    return this.add(base(`ico${detail}`, () => new THREE.IcosahedronGeometry(1, detail)), color, x, y, z, { ...o, s: [r * s[0], r * s[1], r * s[2]] });
  }

  torus(r: number, tube: number, seg: number, color: string, x = 0, y = 0, z = 0, o: PartOpts = {}): this {
    const k = Math.round((tube / r) * 100) / 100;
    const s = o.s ?? [1, 1, 1];
    return this.add(base(`tor${seg}:${k}`, () => new THREE.TorusGeometry(1, k, 5, seg)), color, x, y, z, { ...o, s: [r * s[0], r * s[1], r * s[2]] });
  }

  /** Gable roof with its ridge along X. y is the eaves line. */
  roof(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, o: PartOpts = {}): this {
    const g = base('roof', () => {
      const b = new THREE.BufferGeometry();
      const L = -0.5, R = 0.5, F = 0.5, B = -0.5;
      const v = [
        [L, 0, F], [R, 0, F], [R, 1, 0], [L, 0, F], [R, 1, 0], [L, 1, 0],
        [R, 0, B], [L, 0, B], [L, 1, 0], [R, 0, B], [L, 1, 0], [R, 1, 0],
        [R, 0, F], [R, 0, B], [R, 1, 0], [L, 0, B], [L, 0, F], [L, 1, 0],
        [L, 0, B], [R, 0, B], [R, 0, F], [L, 0, B], [R, 0, F], [L, 0, F],
      ];
      b.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
      return b;
    });
    return this.add(g, color, x, y, z, { ...o, s: [w, h, d] });
  }

  build(ao = 0.22, aoHeight = 1.4): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    // Baked contact darkening keeps props grounded without extra shadow cost.
    for (let i = 0; i < this.pos.length / 3; i += 1) {
      const y = this.pos[i * 3 + 1];
      if (y < aoHeight && this.glow[i] === 0) {
        const k = 1 - ao * (1 - Math.max(0, y) / aoHeight);
        this.col[i * 3] *= k * 0.985;
        this.col[i * 3 + 1] *= k;
        this.col[i * 3 + 2] *= k * 1.02;
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** The one lit material every prop shares. */
export function createPropMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow;');
  };
  return m;
}
