import * as THREE from 'three';
import { PROPS, PROP_IDS, ZONES } from '../sim/config';
import type { PropId } from '../sim/config';
import type { Ent } from '../sim/worldgen';
import { groundHeight, halfWidthAt } from '../sim/terrain';
import { buildLegs, buildProp, buildWallPanel } from './props';
import type { Palette } from './palette';
import type { Scenery } from './terrain';

interface Pool { mesh: THREE.InstancedMesh; n: number; cap: number }

/** Things currently tumbling inside the avalanche. */
/** One piece of a smashed wall in flight. */
interface Panel { key: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; wx: number; wy: number; wz: number; wait: number; t: number }
interface Swallowed { type: PropId; t: number; life: number; u: number; ph: number; scale: number; sx: number; sy: number; sz: number }

const Y = new THREE.Vector3(0, 1, 0);

/** Every prop in the world, one InstancedMesh per type, refilled each frame from the sim. */
export class PropInstances {
  readonly root = new THREE.Group();
  private readonly pools = new Map<string, Pool>();
  private readonly mat: THREE.Material;
  private readonly m = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();
  private readonly swallowed: Swallowed[] = [];
  private readonly panels: Panel[] = [];
  private readonly wobble = new Map<number, number>();
  private readonly legs: { x: number; d: number; t: number }[] = [];
  private palette: Palette;

  constructor(mat: THREE.Material, palette: Palette) {
    this.mat = mat;
    this.palette = palette;
  }

  setPalette(p: Palette): void {
    if (p.key === this.palette.key && this.pools.size) return;
    this.palette = p;
    for (const pool of this.pools.values()) { this.root.remove(pool.mesh); pool.mesh.geometry.dispose(); pool.mesh.dispose(); }
    this.pools.clear();
  }

  /** Build geometry ahead of time so nothing hitches mid-run. */
  prewarm(): void {
    for (const id of PROP_IDS) if (id !== 'wall') this.pool(id);
    for (let z = 0; z < ZONES.length; z += 1) this.pool(`wall${z}`);
    this.pool('legs');
  }

  reset(): void { this.swallowed.length = 0; this.panels.length = 0; this.wobble.clear(); this.legs.length = 0; }

  private pool(key: string): Pool {
    let p = this.pools.get(key);
    if (p) return p;
    const geo = key.startsWith('wall') ? buildWallPanel(Number(key.slice(4)), this.palette) : key === 'legs' ? buildLegs(this.palette) : buildProp(key as PropId, this.palette);
    const cap = key === 'drift' ? 160 : key.startsWith('pine') ? 150 : key.startsWith('wall') ? 60 : 72;
    const mesh = new THREE.InstancedMesh(geo, this.mat, cap);
    mesh.frustumCulled = false;
    mesh.castShadow = key !== 'drift' && key !== 'cornice';
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    p = { mesh, n: 0, cap };
    this.pools.set(key, p);
    this.root.add(mesh);
    return p;
  }

  private put(key: string): void {
    const p = this.pool(key);
    if (p.n >= p.cap) return;
    p.mesh.setMatrixAt(p.n, this.m);
    p.n += 1;
  }

  /** The wall comes apart panel by panel, from the point of impact outwards. */
  smashWall(e: Ent, px: number, speed: number): void {
    const n = Math.ceil(((halfWidthAt(e.d) + 5) * 2) / 6);
    for (let i = 0; i < n; i += 1) {
      const x = (i - (n - 1) / 2) * 6;
      const off = x - px;
      const near = Math.exp(-Math.abs(off) / 26);
      this.panels.push({
        key: `wall${e.zone}`, x, y: groundHeight(x, e.d) - 0.3, z: -e.d,
        vx: Math.sign(off || 1) * (3 + Math.random() * 7) * (0.4 + near), vy: (9 + Math.random() * 9) * (0.35 + near), vz: -speed * (0.75 + Math.random() * 0.75) * (0.3 + near),
        rx: 0, ry: 0, rz: 0, wx: -(2 + Math.random() * 5) * (0.4 + near), wy: (Math.random() - 0.5) * 5, wz: (Math.random() - 0.5) * 6, wait: Math.abs(off) * 0.004, t: 0,
      });
    }
  }

  private flyPanels(dt: number): void {
    for (let i = this.panels.length - 1; i >= 0; i -= 1) {
      const p = this.panels[i];
      p.t += dt;
      if (p.t > 1.7) { this.panels.splice(i, 1); continue; }
      if (p.t > p.wait) {
        p.vy -= 27 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
        const g = groundHeight(p.x, -p.z) - 0.3;
        if (p.y < g && p.vy < 0) { p.y = g; p.vy *= -0.35; p.vz *= 0.7; p.wx *= 0.6; p.wz *= 0.6; }
      }
      this.pos.set(p.x, p.y, p.z);
      this.q.setFromEuler(this.e.set(p.rx, p.ry, p.rz, 'YXZ'));
      this.s.setScalar(THREE.MathUtils.clamp((1.7 - p.t) / 0.5, 0.01, 1));
      this.m.compose(this.pos, this.q, this.s);
      this.put(p.key);
    }
  }

  swallow(e: Ent, px: number, pd: number): void {
    if (this.swallowed.length > 46) this.swallowed.shift();
    this.swallowed.push({ type: e.type, t: 0, life: 1.1 + Math.min(1.6, e.req * 0.07), u: THREE.MathUtils.clamp((e.x - px) / 6, -0.8, 0.8), ph: Math.random() * 0.6, scale: e.scale, sx: e.x - px, sy: 0, sz: -(e.d - pd) });
    if (PROPS[e.type].kind === 'person' && this.legs.length < 40) this.legs.push({ x: e.x, d: pd, t: -0.35 - Math.random() * 0.3 });
  }

  bonk(e: Ent): void { this.wobble.set(e.id, 1); }

  update(dt: number, ents: Ent[], scenery: (cb: (s: Scenery) => void) => void, view: { x: number; d: number; r: number; roll: number; ahead: number; behind: number; alpha: number; t: number; camH: number }): void {
    for (const p of this.pools.values()) p.n = 0;
    const { x: px, d: pd, r } = view;

    for (const e of ents) {
      if (e.state === 1) continue;
      const gap = e.d - pd;
      if (gap > view.ahead || gap < -view.behind) continue;
      if (e.type === 'wall') { this.wall(e, gap, r); continue; }
      const def = PROPS[e.type];
      const gy = groundHeight(e.x, e.d);
      let sy = 1;
      // Tall things are buried once we have passed them, so they never block the camera.
      const tall = def.h * e.scale;
      if (gap < 0 && tall > view.camH * 0.4) sy = THREE.MathUtils.clamp(1 + (gap + r * 0.2) / (r * 0.8 + 3), 0, 1);
      if (sy <= 0.02) continue;
      let yaw = e.rot;
      let lean = 0;
      let hop = 0;
      if (def.move === 'hop' && e.vx !== 0) { yaw = Math.atan2(0, e.vx) ; hop = Math.abs(Math.sin(view.t * 9 + e.t)) * 0.8; }
      else if (def.move === 'ski') { yaw = -e.vx * 0.06; lean = -e.vx * 0.045; }
      else if (def.move === 'flee' && e.vx !== 0) { yaw = e.vx > 0 ? -1.2 : 1.2; hop = Math.abs(Math.sin(view.t * 13 + e.t)) * 0.35; }
      else if (def.kind === 'special') { yaw = e.type === 'freeze' ? Math.sin(view.t * 1.6) * 0.8 : view.t; hop = 0.5 + Math.sin(view.t * 3 + e.id) * 0.3; }
      let shake = 0;
      const wb = this.wobble.get(e.id);
      if (wb) { shake = Math.sin(view.t * 38) * wb * 0.14; const n = wb - dt * 1.3; if (n > 0) this.wobble.set(e.id, n); else this.wobble.delete(e.id); }
      // Grow in at the horizon rather than pop.
      const grow = THREE.MathUtils.clamp((view.ahead - gap) / 16, 0, 1);
      this.pos.set(e.x, gy + hop - 0.06 - tall * (1 - sy), -e.d);
      this.q.setFromEuler(this.e.set(0, yaw, lean + shake, 'YXZ'));
      const k = e.scale * (0.3 + 0.7 * grow);
      this.s.setScalar(k);
      this.m.compose(this.pos, this.q, this.s);
      this.put(e.type);
    }

    scenery((c) => {
      const gap = c.d - pd;
      if (gap > view.ahead || gap < -view.behind) return;
      const def = PROPS[c.type];
      let sy = 1;
      if (gap < 0 && def.h * c.scale > view.camH * 0.7) sy = THREE.MathUtils.clamp(1 + (gap + r * 0.4) / (r + 6), 0, 1);
      if (sy <= 0.02) return;
      const grow = THREE.MathUtils.clamp((view.ahead - gap) / 16, 0, 1);
      this.pos.set(c.x, groundHeight(c.x, c.d) - 0.35 - def.h * c.scale * (1 - sy), -c.d);
      this.q.setFromAxisAngle(Y, c.rot);
      const k = c.scale * (0.3 + 0.7 * grow);
      this.s.setScalar(k);
      this.m.compose(this.pos, this.q, this.s);
      this.put(c.type);
    });

    this.tumble(dt, px, pd, r, view.roll);
    this.popLegs(dt, view.t);
    this.flyPanels(dt);

    for (const p of this.pools.values()) {
      p.mesh.count = p.n;
      p.mesh.visible = p.n > 0;
      if (p.n) p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private wall(e: Ent, gap: number, r: number): void {
    const w = halfWidthAt(e.d) + 5;
    const n = Math.ceil((w * 2) / 6);
    const key = `wall${e.zone}`;
    const sy = gap < 0 ? THREE.MathUtils.clamp(1 + (gap + r) / (r + 4), 0, 1) : 1;
    if (sy <= 0.02) return;
    const shake = (this.wobble.get(e.id) ?? 0) > 0 ? Math.sin(performance.now() * 0.05) * 0.2 : 0;
    for (let i = 0; i < n; i += 1) {
      const x = (i - (n - 1) / 2) * 6;
      this.pos.set(x, groundHeight(x, e.d) - 0.3, -e.d + shake);
      this.q.identity();
      this.s.set(1.01, sy, 1);
      this.m.compose(this.pos, this.q, this.s);
      this.put(key);
    }
  }

  /** Swallowed things roll over the top of the wave until the snow keeps them. */
  private tumble(dt: number, px: number, pd: number, r: number, roll: number): void {
    const gy = groundHeight(px, pd);
    for (let i = this.swallowed.length - 1; i >= 0; i -= 1) {
      const s = this.swallowed[i];
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) { this.swallowed.splice(i, 1); continue; }
      const def = PROPS[s.type];
      const a = s.ph + s.t * (roll * 0.55 + 1.4);
      const wide = Math.sqrt(1 - s.u * s.u * 0.8);
      const rr = r * 0.86 * wide;
      const tx = s.u * r * 1.05;
      const ty = Math.max(0.1, Math.sin(a) * rr * 0.92);
      const tz = -Math.cos(a) * rr * 0.85;
      const blend = Math.min(1, s.t * 6);
      const longest = Math.max(def.rad * 1.4, def.h * 0.7) * s.scale;
      // Big things shrink a little so a tower still fits in the snow that ate it.
      const fit = Math.min(1, (r * 0.75) / longest);
      const size = s.scale * THREE.MathUtils.lerp(1, fit, blend) * (k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45);
      this.pos.set(px + THREE.MathUtils.lerp(s.sx, tx, blend), gy + THREE.MathUtils.lerp(s.sy, ty, blend), -pd + THREE.MathUtils.lerp(s.sz, tz, blend));
      this.q.setFromEuler(this.e.set(-a, s.ph * 7, s.u * 1.2));
      this.s.setScalar(Math.max(0.01, size));
      // Rotate around the middle, not the base.
      this.pos.sub(new THREE.Vector3(0, def.h * 0.42 * size, 0).applyQuaternion(this.q));
      this.m.compose(this.pos, this.q, this.s);
      this.put(s.type);
    }
  }

  private popLegs(dt: number, t: number): void {
    for (let i = this.legs.length - 1; i >= 0; i -= 1) {
      const l = this.legs[i];
      l.t += dt;
      if (l.t > 6) { this.legs.splice(i, 1); continue; }
      if (l.t < 0) continue;
      const pop = Math.min(1, l.t * 6);
      const over = 1 + Math.sin(Math.min(1, l.t * 3) * Math.PI) * 0.4;
      this.pos.set(l.x, groundHeight(l.x, l.d) + 0.1, -l.d);
      this.q.setFromEuler(this.e.set(Math.sin(t * 13 + i) * 0.22, i * 2.1, Math.cos(t * 11 + i) * 0.22));
      this.q2.identity();
      this.s.set(1.25, 1.25 * pop * over, 1.25);
      this.m.compose(this.pos, this.q, this.s);
      this.put('legs');
    }
  }
}
