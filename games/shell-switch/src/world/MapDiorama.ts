import * as THREE from 'three';
import { KitBuilder, type GeoBuilder } from './GeoBuilder';
import type { Materials } from './Materials';
import { createSeededRandom } from '../utils/random';

/**
 * The world map: a tiny low-poly island of Fizzwick with a miniature landmark
 * for every level, joined by a winding road. Rendered in its own scene so the
 * loaded level stays untouched.
 */

/** Landmark anchors in diorama space, in story order (L1..L10), plus the chaos plaza. */
export const MAP_SPOTS: [number, number][] = [
  [-19, 19], [-5, 22], [11, 19], [22, 7], [9, 4], [-8, 6], [-22, -5], [-12, -17], [5, -14], [20, -21],
];
export const CHAOS_SPOT: [number, number] = [-1, -4];

const ISLAND_R = 33;

type Lm = (k: KitBuilder, x: number, z: number) => void;

const brick = '#d8775a';
const cream = '#fbf0dc';

/** Miniature landmarks, roughly 6 units across. */
const LANDMARKS: Lm[] = [
  // L1 station: brick hall, clock, glass canopy, little train.
  (k, x, z) => {
    const w = k.world;
    w.block(x, 0, z, 6, 2.6, 3, brick);
    w.block(x, 2.6, z, 6.3, 0.3, 3.3, cream);
    w.block(x, 2.9, z, 2.2, 1.2, 1.2, brick);
    w.cone(x, 4.1, z, 1.2, 0.8, '#e2473f', 4, { ry: Math.PI / 4 });
    k.glow.cyl(x, 3.5, z + 0.62, 0.42, 0.42, 0.05, '#fbf7ee', 14, { rx: Math.PI / 2, y: 3.5 });
    for (let i = 0; i < 4; i += 1) k.glow.box(x - 2.2 + i * 1.45, 1.4, z + 1.52, 0.8, 0.9, 0.04, '#ffe7a8');
    w.block(x, 0, z + 1.52, 1.1, 1.6, 0.06, '#2d3a6b');
    w.block(x, 0.05, z - 3.2, 9, 0.1, 1.2, '#7d5130');
    for (const [i, c] of [[0, '#e2473f'], [1, '#ffe27a'], [2, '#4a8fe0']] as [number, string][]) {
      w.block(x - 3 + i * 2.4, 0.15, z - 3.2, 2.2, 1.1, 1, c);
      w.block(x - 3 + i * 2.4, 1.25, z - 3.2, 2.3, 0.12, 0.9, cream);
    }
  },
  // L2 wedding: hedge square, gazebo, flower arch.
  (k, x, z) => {
    const w = k.world;
    for (const [dx, dz, ww, dd] of [[0, -2.6, 5.2, 0.6], [-2.6, 0, 0.6, 5.2], [2.6, 0, 0.6, 5.2], [-1.75, 2.6, 1.7, 0.6], [1.75, 2.6, 1.7, 0.6]]) w.block(x + dx, 0, z + dd * 0 + dz, ww, 1.1, dd, '#4f9a5a');
    w.cyl(x, 0, z, 1.6, 1.7, 0.25, cream, 8);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      w.cyl(x + Math.sin(a) * 1.4, 0.25, z + Math.cos(a) * 1.4, 0.07, 0.07, 1.4, cream, 5);
    }
    w.cone(x, 1.65, z, 1.9, 1.2, '#ff8fc0', 8);
    w.sphere(x, 2.95, z, 0.18, '#ffe27a', 6, 4);
    w.add(new THREE.TorusGeometry(0.9, 0.1, 5, 12, Math.PI), cream, { x, y: 0.2, z: z + 4 });
    for (let i = 0; i < 7; i += 1) w.sphere(x + Math.cos((i / 6) * Math.PI) * 0.9, 0.2 + Math.sin((i / 6) * Math.PI) * 0.9, z + 4, 0.16, ['#ff8fc0', '#ffffff', '#ffe27a'][i % 3], 5, 4);
  },
  // L3 circus: striped big top with a flag.
  (k, x, z) => {
    const w = k.world;
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      w.add(new THREE.BoxGeometry(1.0, 1.8, 0.15), i % 2 ? '#e2473f' : '#fbf7ee', { x: x + Math.sin(a) * 2.6, y: 0.9, z: z + Math.cos(a) * 2.6, ry: a });
    }
    for (let i = 0; i < 8; i += 1) w.add(new THREE.ConeGeometry(2.9, 2.4, 16, 1, false, (i / 8) * Math.PI * 2, Math.PI / 4), i % 2 ? '#e2473f' : '#fbf7ee', { x, y: 3.0, z });
    k.metal.cyl(x, 4.2, z, 0.05, 0.05, 1.0, '#2a2238', 4);
    w.add(new THREE.ConeGeometry(0.3, 0.7, 3), '#ffe27a', { x: x + 0.3, y: 5.0, z, rz: -Math.PI / 2, sz: 0.2 });
    w.block(x, 0, z + 2.7, 1.2, 1.3, 0.2, '#2a2238');
  },
  // L4 museum: steps, columns, pediment.
  (k, x, z) => {
    const w = k.world;
    w.block(x, 0, z, 6, 0.3, 4, '#e8e0d0');
    w.block(x, 0.3, z - 0.4, 5.4, 2.2, 2.8, '#f4f0e8');
    for (let i = 0; i < 6; i += 1) w.cyl(x - 2.3 + i * 0.92, 0.3, z + 1.4, 0.16, 0.18, 2.2, '#fbf7ee', 8);
    w.block(x, 2.5, z + 0.3, 5.8, 0.3, 3.4, '#e8e0d0');
    w.add(new THREE.CylinderGeometry(1, 1, 5.8, 3, 1).rotateZ(Math.PI / 2), '#3bb3a8', { x, y: 3.15, z: z + 0.3, sy: 0.5, sz: 1.6 });
    for (let i = 0; i < 3; i += 1) w.block(x, 0.3 - i * 0.1, z + 1.9 + i * 0.3, 3 + i * 0.6, 0.1, 0.3, '#e8e0d0');
  },
  // L5 park: giant tree, pond, flower beds.
  (k, x, z) => {
    const w = k.world;
    w.cyl(x, 0, z, 0.35, 0.5, 2.6, '#7d5130', 7);
    w.add(new THREE.IcosahedronGeometry(1.9, 0), '#5aa652', { x, y: 3.6, z });
    w.add(new THREE.IcosahedronGeometry(1.4, 0), '#6bb35c', { x: x + 1.2, y: 3.0, z: z + 0.6 });
    w.add(new THREE.IcosahedronGeometry(1.2, 0), '#4f9a5a', { x: x - 1.1, y: 3.1, z: z - 0.5 });
    w.cyl(x + 2.8, 0, z + 1.8, 1.4, 1.4, 0.06, '#4a8fe0', 14);
    for (let i = 0; i < 6; i += 1) w.sphere(x - 2.6 + (i % 3) * 0.5, 0.2, z + 2 + Math.floor(i / 3) * 0.5, 0.2, ['#ff6fb5', '#ffe27a', '#e2473f'][i % 3], 5, 4);
    w.block(x - 0.5, 0, z + 2.4, 1.4, 0.4, 0.4, '#b07a48');
  },
  // L6 film studio: soundstage hangar + giant clapperboard.
  (k, x, z) => {
    const w = k.world;
    w.add(new THREE.CylinderGeometry(2.4, 2.4, 5, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), '#c8ccd8', { x, y: 0, z: z - 0.5 });
    w.block(x, 0, z + 2.0, 1.6, 1.8, 0.1, '#2a2238');
    w.block(x + 2.6, 0, z + 2.2, 0.15, 1.6, 0.15, '#2a2238');
    w.block(x + 2.6, 1.6, z + 2.2, 1.8, 1.2, 0.15, '#2a2238');
    for (let i = 0; i < 4; i += 1) w.block(x + 1.9 + i * 0.45, 2.85, z + 2.2, 0.22, 0.3, 0.17, i % 2 ? '#fbf7ee' : '#2a2238');
    k.glow.box(x - 2.6, 0.4, z + 2, 0.5, 0.5, 0.5, '#fff4b0');
    w.block(x, 2.3, z + 2.0, 3, 0.6, 0.1, '#ffe27a');
  },
  // L7 stadium: oval stands round a green pitch.
  (k, x, z) => {
    const w = k.world;
    w.add(new THREE.CylinderGeometry(3.6, 3.8, 0.12, 20), '#6bc85a', { x, y: 0.06, z, sx: 1.3 });
    w.add(new THREE.CylinderGeometry(2.4, 2.4, 0.02, 20), '#ffffff', { x, y: 0.13, z, sx: 1.3, sy: 1 });
    w.add(new THREE.CylinderGeometry(2.3, 2.3, 0.04, 20), '#6bc85a', { x, y: 0.14, z, sx: 1.3 });
    for (let i = 0; i < 20; i += 1) {
      const a = (i / 20) * Math.PI * 2;
      w.add(new THREE.BoxGeometry(1.4, 1.4, 0.9), i % 2 ? '#4a8fe0' : '#ffe27a', { x: x + Math.sin(a) * 4.6 * 1.3, y: 0.7, z: z + Math.cos(a) * 4.6, ry: a, rx: -0.3 });
    }
    for (const s of [-1, 1]) k.glow.box(x + s * 6.2, 3, z, 0.3, 0.6, 1.2, '#fff8d0');
  },
  // L8 supermarket: big box, sign band, carts.
  (k, x, z) => {
    const w = k.world;
    w.block(x, 0, z, 6, 2.4, 4, '#fbf7ee');
    w.block(x, 2.4, z, 6.2, 0.2, 4.2, '#e2473f');
    w.block(x, 1.8, z + 2.05, 5, 0.6, 0.12, '#e2473f');
    k.glow.box(x, 0.8, z + 2.04, 3.6, 1.0, 0.05, '#cfe8ff');
    for (let i = 0; i < 3; i += 1) k.metal.add(new THREE.BoxGeometry(0.5, 0.4, 0.7), '#c8ccd8', { x: x + 2 + i * 0.3, y: 0.35, z: z + 3.2 });
  },
  // L9 lab: domed observatory + glowing tubes + antenna.
  (k, x, z) => {
    const w = k.world;
    w.block(x, 0, z, 5, 2, 3.4, '#c8ccd8');
    w.sphere(x - 1, 2, z, 1.4, '#e8ecf4', 12, 8, { sy: 0.9 });
    k.metal.cyl(x + 1.6, 2, z, 0.06, 0.06, 2.4, '#2a2238', 4);
    k.glow.sphere(x + 1.6, 4.5, z, 0.2, '#ff6fb5', 6, 4);
    for (let i = 0; i < 3; i += 1) k.glow.cyl(x - 1.5 + i * 1.5, 0, z + 2.2, 0.25, 0.25, 1.3, ['#5fe0b8', '#ffe27a', '#b48cf0'][i], 8);
  },
  // L10 city hall: grand facade, gold dome, flag.
  (k, x, z) => {
    const w = k.world;
    w.block(x, 0, z, 8, 0.4, 5, '#e8d8c0');
    w.block(x, 0.4, z - 0.4, 7.4, 3, 3.6, '#f4e6c8');
    for (let i = 0; i < 6; i += 1) w.cyl(x - 2.8 + i * 1.12, 0.4, z + 1.6, 0.2, 0.22, 3, '#fbf7ee', 8);
    w.block(x, 3.4, z, 7.8, 0.35, 4.6, '#e8d8c0');
    w.cyl(x, 3.75, z - 0.4, 1.5, 1.6, 1.2, '#f4e6c8', 12);
    w.sphere(x, 4.95, z - 0.4, 1.5, '#f2c14e', 12, 8, { sy: 0.9 });
    k.metal.cyl(x, 6.2, z - 0.4, 0.05, 0.05, 1.6, '#2a2238', 4);
    w.block(x + 0.5, 7.2, z - 0.4, 0.9, 0.5, 0.05, '#e2473f');
    for (let i = 0; i < 3; i += 1) w.block(x, 0.4 - i * 0.13, z + 2.6 + i * 0.3, 3 + i * 0.6, 0.13, 0.3, '#e8d8c0');
  },
];

export class MapDiorama {
  readonly scene = new THREE.Scene();
  private readonly roadTodo: THREE.MeshStandardMaterial;
  private readonly roadDone: THREE.MeshStandardMaterial;
  private readonly segments: THREE.Mesh[] = [];
  private readonly fog: THREE.Group[] = [];
  private readonly flags: THREE.Group[] = [];
  private readonly water: THREE.Mesh;
  private readonly clouds = new THREE.Group();
  private readonly boats: THREE.Object3D[] = [];
  /** Screen anchors (top of each landmark). */
  readonly anchors: THREE.Vector3[] = [];
  readonly chaosAnchor = new THREE.Vector3(CHAOS_SPOT[0], 3.2, CHAOS_SPOT[1]);

  constructor(mats: Materials) {
    const s = this.scene;
    s.background = new THREE.Color('#8fd0f0');
    s.fog = new THREE.Fog('#a8dcf4', 70, 140);
    s.add(new THREE.HemisphereLight('#fff6e8', '#5a8a6a', 1.9));
    const sun = new THREE.DirectionalLight('#fff0d0', 2.6);
    sun.position.set(-20, 40, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -40;
    sc.right = 40;
    sc.top = 40;
    sc.bottom = -40;
    sc.near = 1;
    sc.far = 120;
    sun.shadow.bias = -0.0008;
    s.add(sun);
    s.add(sun.target);

    const rng = createSeededRandom(2024);
    const k = new KitBuilder();
    const w = k.world;

    // ---- island: layered grass disc with sandy beach and cliff skirt
    w.add(new THREE.CylinderGeometry(ISLAND_R + 2.5, ISLAND_R + 1, 3, 40), '#e8d4a0', { y: -1.6 });
    w.add(new THREE.CylinderGeometry(ISLAND_R, ISLAND_R + 0.6, 0.6, 40), '#7cc56b', { y: -0.3 });
    for (let i = 0; i < 70; i += 1) {
      const a = rng() * Math.PI * 2;
      const r = rng() * (ISLAND_R - 3);
      w.add(new THREE.CircleGeometry(1.2 + rng() * 2.2, 6), rng() < 0.5 ? '#8fd17a' : '#6bb35c', { x: Math.cos(a) * r, y: 0.01 + i * 0.0002, z: Math.sin(a) * r, rx: -Math.PI / 2 });
    }
    // River (west → east) with a bridge where the road crosses.
    const riverPts = [new THREE.Vector3(-36, 0, -6), new THREE.Vector3(-16, 0, -11), new THREE.Vector3(0, 0, -7), new THREE.Vector3(16, 0, -10), new THREE.Vector3(36, 0, -4)];
    const river = new THREE.CatmullRomCurve3(riverPts);
    for (let i = 0; i <= 80; i += 1) {
      const p = river.getPoint(i / 80);
      if (Math.hypot(p.x, p.z) > ISLAND_R + 0.5) continue;
      w.add(new THREE.CircleGeometry(2.2, 10), '#5ab4e8', { x: p.x, y: 0.03, z: p.z, rx: -Math.PI / 2 });
    }

    // ---- road segments between landmarks (one mesh each so progress can light them)
    const pts = MAP_SPOTS.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.roadTodo = new THREE.MeshStandardMaterial({ color: '#efe0c0', roughness: 0.9, flatShading: true });
    this.roadDone = new THREE.MeshStandardMaterial({ color: '#ffd84a', roughness: 0.6, emissive: '#806010', emissiveIntensity: 0.25, flatShading: true });
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const mid = a.clone().lerp(b, 0.5);
      const side = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar((i % 2 ? 1 : -1) * 2.5);
      const curve = new THREE.QuadraticBezierCurve3(a, mid.add(side), b);
      const geos: THREE.BufferGeometry[] = [];
      const n = Math.ceil(curve.getLength() / 1.1);
      for (let j = 1; j < n; j += 1) {
        const t = j / n;
        const p = curve.getPoint(t);
        const tan = curve.getTangent(t);
        if (j > 2 && j < n - 2) {
          const g = new THREE.CylinderGeometry(0.75, 0.75, 0.12, 8);
          g.translate(p.x, 0.08, p.z);
          geos.push(g);
        }
        // Bridge rails where the road meets the river.
        const rp = closestOnCurve(river, p);
        if (rp < 2.4 && j % 2 === 0) {
          const off = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
          for (const sgn of [-1, 1]) k.world.block(p.x + off.x * 1.0 * sgn, 0.1, p.z + off.z * 1.0 * sgn, 0.2, 0.5, 0.2, '#7d5130');
        }
      }
      const merged = mergeAll(geos);
      const m = new THREE.Mesh(merged, this.roadTodo);
      m.receiveShadow = true;
      this.segments.push(m);
      s.add(m);
    }
    // Spur to the chaos plaza.
    for (let j = 0; j < 7; j += 1) w.cyl(CHAOS_SPOT[0] + (9 - CHAOS_SPOT[0]) * (j / 7), 0.02, CHAOS_SPOT[1] + (4 - CHAOS_SPOT[1]) * (j / 7), 0.6, 0.6, 0.1, '#e8d4b8', 8);

    // ---- landmarks + fog clouds over locked ones + done flags
    MAP_SPOTS.forEach(([x, z], i) => {
      w.cyl(x, 0, z, 4.6, 4.8, 0.15, i % 2 ? '#e8dcc0' : '#efe4cc', 16);
      LANDMARKS[i](k, x, z);
      this.anchors.push(new THREE.Vector3(x, i === 9 ? 7.5 : 5, z));
      const fog = new THREE.Group();
      const fk = new KitBuilder();
      for (let c = 0; c < 7; c += 1) {
        const a = (c / 7) * Math.PI * 2;
        fk.smooth.add(new THREE.IcosahedronGeometry(1.8 + (c % 3) * 0.5, 1), '#ffffff', { x: Math.cos(a) * 2.6, y: 2 + (c % 2) * 1.2, z: Math.sin(a) * 2.6 });
      }
      fk.smooth.add(new THREE.IcosahedronGeometry(2.6, 1), '#f4f8ff', { y: 3.4 });
      fk.buildInto(fog, mats, `fog${i}`, false);
      fog.position.set(x, 0, z);
      s.add(fog);
      this.fog.push(fog);
      const flag = new THREE.Group();
      const flk = new KitBuilder();
      flk.metal.cyl(0, 0, 0, 0.06, 0.06, 2.2, '#2a2238', 5);
      flk.glow.add(new THREE.BoxGeometry(0.9, 0.55, 0.05), '#5fe0b8', { x: 0.47, y: 1.95 });
      flk.buildInto(flag, mats, `flag${i}`, false);
      flag.position.set(x + 3.4, 0, z + 2.6);
      s.add(flag);
      this.flags.push(flag);
    });
    // Chaos plaza: fountain.
    w.cyl(CHAOS_SPOT[0], 0, CHAOS_SPOT[1], 3.4, 3.5, 0.15, '#f0e2c6', 16);
    w.cyl(CHAOS_SPOT[0], 0, CHAOS_SPOT[1], 1.6, 1.7, 0.5, '#d9cdb8', 12);
    w.cyl(CHAOS_SPOT[0], 0.5, CHAOS_SPOT[1], 0.25, 0.3, 1.0, '#d9cdb8', 8);
    w.cyl(CHAOS_SPOT[0], 0.45, CHAOS_SPOT[1], 1.45, 1.45, 0.06, '#5ab4e8', 12);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      w.cyl(CHAOS_SPOT[0] + Math.cos(a) * 2.8, 0, CHAOS_SPOT[1] + Math.sin(a) * 2.8, 0.18, 0.2, 0.9, ['#ff6fb5', '#ffe27a', '#5fe0b8'][i % 3], 6);
    }

    // ---- scattered trees and houses, kept off the road and landmarks
    const clear = (x: number, z: number, r: number) => {
      if (Math.hypot(x, z) > ISLAND_R - 2.5) return false;
      for (const [sx, sz] of [...MAP_SPOTS, CHAOS_SPOT]) if (Math.hypot(x - sx, z - sz) < 6 + r) return false;
      for (const seg of this.segments) {
        const pos = seg.geometry.getAttribute('position');
        for (let v = 0; v < pos.count; v += 40) if (Math.hypot(pos.getX(v) - x, pos.getZ(v) - z) < 1.8 + r) return false;
      }
      if (closestOnCurve(river, new THREE.Vector3(x, 0, z)) < 3 + r) return false;
      return true;
    };
    const houseC = ['#f39a3d', '#9fd8ff', '#ff8fc0', '#ffe27a', '#b79cf0', '#9ff0cf'];
    let placed = 0;
    for (let i = 0; i < 900 && placed < 95; i += 1) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * ISLAND_R;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const house = rng() < 0.22;
      if (!clear(x, z, house ? 1.4 : 0.6)) continue;
      placed += 1;
      if (house) {
        const ry = rng() * Math.PI;
        const c = houseC[Math.floor(rng() * houseC.length)];
        w.push({ x, z, ry });
        w.block(0, 0, 0, 1.8, 1.2, 1.4, c);
        w.add(new THREE.CylinderGeometry(0.9, 0.9, 1.9, 3, 1).rotateZ(Math.PI / 2), '#c8553d', { y: 1.55, sy: 0.7, sz: 1.1 });
        w.pop();
      } else {
        const sz = 0.7 + rng() * 0.6;
        w.cyl(x, 0, z, 0.12 * sz, 0.16 * sz, 0.8 * sz, '#7d5130', 5);
        if (rng() < 0.5) w.cone(x, 0.6 * sz, z, 0.8 * sz, 1.8 * sz, rng() < 0.5 ? '#4f9a5a' : '#5aa652', 6);
        else w.add(new THREE.IcosahedronGeometry(0.85 * sz, 0), rng() < 0.5 ? '#5aa652' : '#6bb35c', { x, y: 1.3 * sz, z });
      }
    }
    k.buildInto(s, mats, 'map', true);

    // ---- sea, boats, clouds
    this.water = new THREE.Mesh(new THREE.CircleGeometry(160, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4fb4e8', roughness: 0.3, metalness: 0.1 }));
    this.water.position.y = -1.2;
    this.water.receiveShadow = true;
    s.add(this.water);
    for (let i = 0; i < 3; i += 1) {
      const bk = new KitBuilder();
      bk.world.block(0, 0, 0, 1.6, 0.4, 0.7, ['#e2473f', '#fbf7ee', '#ffe27a'][i]);
      bk.world.add(new THREE.ConeGeometry(0.6, 1.4, 3), '#fbf7ee', { y: 1.0, sz: 0.15 });
      const g = new THREE.Group();
      bk.buildInto(g, mats, `boat${i}`, true);
      g.position.set(Math.cos(i * 2.1) * (ISLAND_R + 7), -1.15, Math.sin(i * 2.1) * (ISLAND_R + 7));
      g.userData.a = i * 2.1;
      s.add(g);
      this.boats.push(g);
    }
    const ck = new KitBuilder();
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2 + rng();
      const r = 28 + rng() * 22;
      for (let j = 0; j < 3; j += 1) ck.smooth.add(new THREE.IcosahedronGeometry(2.4 + rng() * 1.6, 1), '#ffffff', { x: Math.cos(a) * r + (j - 1) * 2.6, y: 16 + rng() * 4, z: Math.sin(a) * r, sy: 0.6 });
    }
    ck.buildInto(this.clouds, mats, 'clouds', false);
    s.add(this.clouds);
  }

  /** Light the road, lift fog and plant flags to match progress. */
  setProgress(done: boolean[], unlocked: boolean[], chaosOpen: boolean): void {
    this.segments.forEach((m, i) => (m.material = done[i] ? this.roadDone : this.roadTodo));
    this.fog.forEach((f, i) => (f.visible = !unlocked[i]));
    this.flags.forEach((f, i) => (f.visible = done[i]));
    void chaosOpen;
  }

  update(t: number, dt: number): void {
    this.clouds.rotation.y += dt * 0.01;
    for (const b of this.boats) {
      const a = (b.userData.a as number) + t * 0.03;
      b.position.set(Math.cos(a) * (ISLAND_R + 7), -1.15 + Math.sin(t * 1.5 + a) * 0.08, Math.sin(a) * (ISLAND_R + 7));
      b.rotation.y = -a;
    }
    this.flags.forEach((f, i) => (f.rotation.y = Math.sin(t * 1.3 + i) * 0.25));
    this.fog.forEach((f, i) => (f.position.y = Math.sin(t * 0.6 + i) * 0.25));
  }
}

function closestOnCurve(c: THREE.Curve<THREE.Vector3>, p: THREE.Vector3): number {
  let best = Infinity;
  for (let i = 0; i <= 60; i += 1) {
    const q = c.getPoint(i / 60);
    best = Math.min(best, Math.hypot(q.x - p.x, q.z - p.z));
  }
  return best;
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  const parts = geos.map((g) => g.toNonIndexed());
  for (const g of parts) count += g.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    g.computeVertexNormals();
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export type { GeoBuilder };
