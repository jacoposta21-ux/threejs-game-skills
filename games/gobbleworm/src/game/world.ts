import * as THREE from 'three';
import { rnd, range } from '../core/rng';
import { buildGeo, PROPS, type PropDef } from './props';
import { propMaterial, Kit } from './geo';
import { HALF, ISLANDS, Layout, type Island } from './islands';

export interface Item {
  type: string; def: PropDef; x: number; z: number; rot: number; s: number;
  hp: number; max: number; state: 0 | 1 | 2; t: number; shake: number; y: number; tx: number; tz: number;
  mesh: THREE.InstancedMesh; spin: THREE.InstancedMesh | null; idx: number; spinA: number;
  hx: number; hz: number; cool: number; color: THREE.Color; warned: boolean;
}
const CELL = 8, GN = Math.ceil((HALF * 2) / CELL);
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const SHAKE_PROOF = 0.001;

/** Signed distance to the rounded island outline (negative = inside). */
export function edgeDist(x: number, z: number): number {
  const qx = Math.abs(x) - 44, qz = Math.abs(z) - 44;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 16;
}

export class World {
  group = new THREE.Group();
  items: Item[] = []; movers: Item[] = []; cannons: Item[] = []; spinners: Item[] = [];
  landmark!: Item; island!: Island;
  total = 0; eaten = 0;
  private cells: Item[][] = [];
  private active = new Set<Item>();
  private mat = propMaterial();
  private geoCache = new Map<string, THREE.BufferGeometry>();
  private mask = new Uint8Array(256 * 256);
  private maskTex = new THREE.DataTexture(this.mask, 256, 256, THREE.RedFormat);
  private maskDirty = false;
  private water: THREE.ShaderMaterial;
  private waterMesh: THREE.Mesh;
  private disposables: Array<{ dispose(): void }> = [];
  private dirty = new Set<THREE.InstancedMesh>();

  constructor(private texSize: number) {
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.LinearFilter;
    this.water = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, sky: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 p;void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xz;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `uniform float t;uniform vec3 a,b,sky;varying vec2 p;
float sd(vec2 q){q=abs(q)-44.;return length(max(q,0.))+min(max(q.x,q.y),0.)-16.;}
void main(){float d=sd(p);float w=sin(p.x*.35+t)*sin(p.y*.31-t*.8)+sin((p.x+p.y)*.17+t*.6);
vec3 c=mix(a,b,smoothstep(0.,34.,d+w*1.5));
float f=d+w*.45;float ring=smoothstep(.7,.4,f)+.55*smoothstep(.55,.0,abs(f-3.6-sin(t*.9)*.8))+.28*smoothstep(.45,0.,abs(f-7.2-sin(t*.9+1.)*1.));
float gl=smoothstep(1.62,1.8,w+sin(p.x*1.7+t*1.3)*.3)*.35;
c=mix(c,vec3(1.),clamp(ring+gl,0.,.92));
c=mix(c,sky,smoothstep(110.,300.,length(p)));gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`,
    });
    this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), this.water);
    this.waterMesh.rotation.x = -Math.PI / 2; this.waterMesh.position.y = -4.5;
  }

  private geo(type: string, spin = false): THREE.BufferGeometry {
    const k = type + (spin ? '*' : '');
    let g = this.geoCache.get(k);
    if (!g) { const d = PROPS[type]; g = buildGeo(spin ? d.spin!.build : d.build, !spin); this.geoCache.set(k, g); }
    return g;
  }

  build(index: number, hpMul: number): void {
    this.clear();
    const isl = (this.island = ISLANDS[index]);
    const cv = document.createElement('canvas'); cv.width = cv.height = this.texSize;
    const g = cv.getContext('2d')!; g.fillStyle = isl.ground; g.fillRect(0, 0, cv.width, cv.height);
    const L = new Layout(g, cv.width / (HALF * 2));
    isl.layout(L);
    // guarantee cannons after layout so they sit in open ground
    for (let i = 0, t = 0; i < isl.cannons && t < 400; t++) if (L.put('cannon', range(-50, 50), range(-50, 28), 0)) i++;
    for (let i = 0; i < 7; i++) L.items.push({ type: i < 6 ? 'balloon' : 'golduck', x: range(-48, 48), z: range(-48, 20), rot: rnd() * 6, s: 1 });
    // soft grain so flat areas do not read as plastic
    for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.035)'; g.beginPath(); g.arc(rnd() * cv.width, rnd() * cv.width, 1 + rnd() * cv.width / 340, 0, 7); g.fill(); }
    // contact shadows under everything: grounds props even when real shadows are off
    for (const p of L.items) { const d = PROPS[p.type]; if (d.kind === 'flyer' || d.r < 0.5) continue; const X = (p.x + HALF) / (HALF * 2) * cv.width, Z = (p.z + HALF) / (HALF * 2) * cv.width, r = d.r * p.s * 1.05 * cv.width / (HALF * 2); const q = g.createRadialGradient(X, Z, r * 0.3, X, Z, r * 1.15); q.addColorStop(0, 'rgba(30,30,60,.34)'); q.addColorStop(1, 'rgba(30,30,60,0)'); g.fillStyle = q; g.fillRect(X - r * 1.2, Z - r * 1.2, r * 2.4, r * 2.4); }
    this.buildGround(isl, cv);

    const by = new Map<string, typeof L.items>();
    for (const p of L.items) { if (!by.has(p.type)) by.set(p.type, []); by.get(p.type)!.push(p); }
    this.cells = Array.from({ length: GN * GN }, () => []);
    for (const [type, list] of by) {
      const def = PROPS[type];
      const mesh = new THREE.InstancedMesh(this.geo(type), this.mat, list.length);
      const spin = def.spin ? new THREE.InstancedMesh(this.geo(type, true), this.mat, list.length) : null;
      for (const m of spin ? [mesh, spin] : [mesh]) { m.frustumCulled = false; m.receiveShadow = false; m.castShadow = def.r > 0.6; this.group.add(m); this.disposables.push(m); }
      list.forEach((p, idx) => {
        const big = def.kind === 'landmark';
        const color = new THREE.Color(def.tints ? def.tints[Math.floor(rnd() * def.tints.length)] : 0xffffff);
        const hp = def.hp * hpMul;
        const it: Item = { type, def, x: p.x, z: p.z, rot: p.rot, s: p.s, hp, max: hp, state: 0, t: 0, shake: 0, y: 0, tx: 0, tz: 0, mesh, spin, idx, spinA: rnd() * 6, hx: p.x, hz: p.z, cool: range(1, 4), color, warned: false };
        mesh.setColorAt(idx, color);
        if (def.kind === 'flyer') it.y = 5.2;
        this.items.push(it);
        if (def.kind === 'critter' || def.kind === 'flyer') this.movers.push(it);
        else this.cells[this.cell(p.x, p.z)].push(it);
        if (def.kind === 'cannon') this.cannons.push(it);
        if (def.spin) this.spinners.push(it);
        if (big) this.landmark = it;
        this.write(it);
      });
    }
    this.total = this.items.length; this.eaten = 0;
    this.flush();
  }

  private buildGround(isl: Island, cv: HTMLCanvasElement): void {
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.flipY = false;
    this.mask.fill(0); this.maskTex.needsUpdate = true;
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    const soil = new THREE.Color(isl.soilHex);
    mat.onBeforeCompile = (s) => {
      s.uniforms.mk = { value: this.maskTex }; s.uniforms.soil = { value: soil };
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D mk;uniform vec3 soil;')
        .replace('#include <map_fragment>', `#include <map_fragment>
float mv=texture2D(mk,vMapUv).r;float gn=fract(sin(dot(floor(vMapUv*620.),vec2(12.99,78.23)))*43758.5);
float mm=smoothstep(.30,.42,mv+(gn-.5)*.14);float rim=smoothstep(.16,.28,mv+(gn-.5)*.1)-mm;
diffuseColor.rgb=mix(diffuseColor.rgb,soil*(.82+gn*.22)*(1.12-.3*mv),mm);diffuseColor.rgb*=1.+rim*.16;`);
    };
    const pts: Array<[number, number]> = [];
    for (let c = 0; c < 4; c++) for (let i = 0; i <= 10; i++) { const a = c * Math.PI / 2 + i / 10 * Math.PI / 2; pts.push([Math.sign(Math.cos(c * Math.PI / 2 + 0.7)) * 44 + Math.cos(a) * 16, Math.sign(Math.sin(c * Math.PI / 2 + 0.7)) * 44 + Math.sin(a) * 16]); }
    const pos: number[] = [], uv: number[] = [], n = pts.length;
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; for (const [x, z] of [[0, 0], b, a]) { pos.push(x, 0, z); uv.push((x + HALF) / (HALF * 2), (z + HALF) / (HALF * 2)); } }
    const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    top.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const ground = new THREE.Mesh(top, mat); ground.receiveShadow = true;
    // layered cliff
    const cp: number[] = [], cc: number[] = [], lip = new THREE.Color(isl.edge), cl = new THREE.Color(isl.cliff), dk = cl.clone().multiplyScalar(0.72);
    const dense: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)); for (let j = 0; j < k; j++) dense.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    const rings: Array<[number, number, THREE.Color]> = [[1, 0, lip], [1.012, -0.5, lip], [1.0, -1.1, lip], [0.985, -1.15, cl], [0.99, -3, cl], [0.97, -3.1, dk], [0.98, -6, dk]];
    const jit = dense.map(() => [rnd(), rnd()]);
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < dense.length; i++) {
      const v = (q: number, w: number): number[] => { const d = dense[w % dense.length], [f, y] = rings[q], j = q >= 2 ? (jit[w % dense.length][q % 2] - 0.5) : 0; return [d[0] * (f + j * 0.02), y + (q === 2 || q === 3 ? j * 0.9 : 0), d[1] * (f + j * 0.02)]; };
      const A = v(r, i), B = v(r, i + 1), C = v(r + 1, i), D = v(r + 1, i + 1), col = rings[r + 1][2];
      for (const p of [A, B, C, B, D, C]) { cp.push(...p); cc.push(col.r, col.g, col.b); }
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3)); cg.computeVertexNormals();
    const cm = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const cliff = new THREE.Mesh(cg, cm);
    // distant islets and clouds frame the horizon
    const k = new Kit();
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28 + rnd() * 0.3, d = range(95, 160), r = range(4, 13); k.ball(isl.cliff, r, Math.cos(a) * d, -5, Math.sin(a) * d, 1.1, 0.45, 1).ball(isl.edge, r * 0.92, Math.cos(a) * d, -3.6, Math.sin(a) * d, 1.05, 0.42, 1); }
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28 + 0.2, d = range(125, 190), y = range(4, 16); for (let j = 0; j < 4; j++) k.ball(0xffffff, range(4, 8), Math.cos(a) * d + j * 6 - 9, y + (j % 2) * 2, Math.sin(a) * d, 1.3, 0.7, 1); }
    const far = new THREE.Mesh(k.build(false), this.mat); far.frustumCulled = false;
    this.group.add(ground, cliff, far, this.waterMesh);
    this.disposables.push(tex, mat, top, cg, cm, far.geometry);
    this.water.uniforms.a.value.setHex(isl.water); this.water.uniforms.b.value.setHex(isl.waterDeep); this.water.uniforms.sky.value.setHex(isl.sky);
  }

  private clear(): void {
    this.group.clear(); this.disposables.forEach((d) => d.dispose()); this.disposables = [];
    this.items = []; this.movers = []; this.cannons = []; this.spinners = []; this.active.clear(); this.dirty.clear();
  }
  private cell(x: number, z: number): number { const c = (v: number): number => Math.max(0, Math.min(GN - 1, Math.floor((v + HALF) / CELL))); return c(x) + c(z) * GN; }

  /** Ground-level items near a point. Items are bucketed by centre, so pad by the largest radius. */
  near(x: number, z: number, r: number, fn: (it: Item, d: number) => void): void {
    const R = r + 6, x0 = Math.max(0, Math.floor((x - R + HALF) / CELL)), x1 = Math.min(GN - 1, Math.floor((x + R + HALF) / CELL)), z0 = Math.max(0, Math.floor((z - R + HALF) / CELL)), z1 = Math.min(GN - 1, Math.floor((z + R + HALF) / CELL));
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) for (const it of this.cells[i + j * GN]) { if (it.state) continue; const d = Math.hypot(it.x - x, it.z - z) - it.def.r * it.s; if (d < r) fn(it, d); }
    for (const it of this.movers) { if (it.state) continue; const d = Math.hypot(it.x - x, it.z - z) - it.def.r * it.s; if (d < r) fn(it, d); }
  }
  hit(it: Item, k: number): void { it.shake = Math.max(it.shake, k); this.active.add(it); }
  swallow(it: Item): void { it.state = 1; it.t = 0; this.eaten++; this.active.add(it); }

  stamp(x: number, z: number, r: number): void {
    const s = 256 / (HALF * 2), cx = (x + HALF) * s, cz = (z + HALF) * s, R = r * s + 0.8;
    for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(255, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(255, cx + R); i++) {
      const v = Math.max(0, 1 - Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / R) * 255; const k = j * 256 + i;
      if (v > this.mask[k]) { this.mask[k] = v; this.maskDirty = true; }
    }
  }

  update(dt: number, time: number, hx: number, hz: number, hy: number, wr: number, scare: boolean): void {
    this.water.uniforms.t.value = time;
    for (const it of this.movers) {
      if (it.state) continue;
      if (it.def.kind === 'flyer') {
        it.spinA += dt * 0.35; it.x = it.hx + Math.cos(it.spinA) * 5; it.z = it.hz + Math.sin(it.spinA) * 5;
        it.rot = -it.spinA - Math.PI / 2; it.y = 4.6 + Math.sin(time * 1.7 + it.idx) * 0.5;
      } else {
        const dx = it.x - hx, dz = it.z - hz, d = Math.hypot(dx, dz);
        it.cool -= dt;
        if (scare && d < 6 + wr * 2 && d > 0.01) { // panic hop away, slower than the worm
          const v = 3.4 * dt, nx = it.x + dx / d * v, nz = it.z + dz / d * v;
          if (edgeDist(nx, nz) < -2) { it.x = nx; it.z = nz; }
          it.rot = Math.atan2(-dz, dx); it.y = Math.abs(Math.sin(time * 13 + it.idx)) * 0.5;
        } else if (it.cool < 0) {
          const v = 0.9 * dt, nx = it.x + Math.cos(it.rot) * v, nz = it.z - Math.sin(it.rot) * v;
          if (edgeDist(nx, nz) < -3 && Math.hypot(nx - it.hx, nz - it.hz) < 4) { it.x = nx; it.z = nz; } else it.rot += 2.4;
          it.y = Math.abs(Math.sin(time * 7 + it.idx)) * 0.14;
          if (it.cool < -1.6) { it.cool = range(1.5, 5); it.rot += range(-1.5, 1.5); it.y = 0; }
        }
      }
      this.write(it);
    }
    for (const it of this.spinners) { if (it.state === 2) continue; if (it.def.spin!.speed) it.spinA += dt * it.def.spin!.speed; this.write(it); }
    for (const it of this.active) {
      if (it.state === 1) {
        const small = it.def.r < 1.7 && it.def.kind !== 'landmark', dur = small ? 0.22 : it.def.kind === 'landmark' ? 1.5 : 0.5;
        it.t += dt / dur;
        if (it.t >= 1) { it.state = 2; it.mesh.setMatrixAt(it.idx, ZERO); it.spin?.setMatrixAt(it.idx, ZERO); this.mark(it); this.active.delete(it); continue; }
        if (small) { const k = 1 - Math.exp(-dt * 22); it.x += (hx - it.x) * k; it.z += (hz - it.z) * k; it.y += (Math.max(0.2, hy + wr * 0.4) - it.y) * k; it.tx += dt * 14; }
        else { it.tx = Math.sin(time * 40) * 0.05 + it.t * 0.3; it.tz = Math.cos(time * 37) * 0.05; }
        this.write(it);
      } else if (it.state === 0) {
        it.shake *= Math.exp(-dt * 7);
        if (it.shake < 0.01) { it.shake = 0; it.tx = it.tz = 0; this.active.delete(it); }
        else { const a = Math.min(0.22, it.shake * (it.def.h > 4 ? 0.035 : 0.13)); it.tx = Math.sin(time * 47 + it.idx) * a; it.tz = Math.cos(time * 41 + it.idx * 2) * a; }
        this.write(it);
      } else this.active.delete(it);
    }
    if (this.maskDirty) { this.maskTex.needsUpdate = true; this.maskDirty = false; }
    this.flush();
  }
  private mark(it: Item): void { this.dirty.add(it.mesh); if (it.spin) this.dirty.add(it.spin); }
  private flush(): void { for (const m of this.dirty) m.instanceMatrix.needsUpdate = true; this.dirty.clear(); }

  private write(it: Item): void {
    // Buildings are eaten from below: they sink as they lose hp.
    const hurt = 1 - it.hp / it.max, sinkable = it.def.r >= 1.7;
    let y = it.y + (sinkable ? -it.def.h * 0.42 * hurt : 0), s = it.s;
    if (it.state === 1) { if (it.def.r < 1.7 && it.def.kind !== 'landmark') s *= 1 - it.t * 0.75; else { y = -it.def.h * (0.42 + 0.75 * it.t * it.t); s *= 1 - it.t * 0.25; } }
    P.set(it.x, y, it.z); Q.setFromEuler(E.set(it.tx, it.rot, it.tz + SHAKE_PROOF)); S.set(s, s, s);
    M.compose(P, Q, S); it.mesh.setMatrixAt(it.idx, M);
    if (it.spin) {
      const sp = it.def.spin!;
      E.set(sp.axis === 'x' ? it.spinA : 0, sp.axis === 'y' ? it.spinA : 0, sp.axis === 'z' ? it.spinA : 0);
      M2.compose(P.set(sp.x ?? 0, sp.y, sp.z), Q.setFromEuler(E), S.set(1, 1, 1)); it.spin.setMatrixAt(it.idx, M.multiply(M2));
    }
    this.mark(it);
  }
  setShadows(on: boolean): void { this.group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.castShadow = on; }); }
}
