import * as THREE from 'three';
import { groundHeight } from '../sim/terrain';
import { createRng } from '../sim/rng';
import type { Palette } from './palette';

const CHUNKS = 320;
const SEG = 72;
const CROSS = 7;
const STEP = 1.5;

/** The star of the show: a rolling wall of snow, its loose boulders and the track it leaves. */
export class AvalancheView {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  private readonly core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly coreU = { uRoll: { value: 0 }, uGlow: { value: 0.05 }, uCold: { value: 0 }, uHot: { value: new THREE.Color('#ffffff') } };
  private readonly chunks: THREE.InstancedMesh;
  private readonly chunkMat: THREE.MeshLambertMaterial;
  private readonly spec: { u: number; ph: number; k: number; s: number; sp: number; o: number }[] = [];
  private readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly tp: Float32Array;
  private readonly tc: Float32Array;
  private readonly pts: { x: number; d: number; r: number }[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly cMid = new THREE.Color();
  private readonly cEdge = new THREE.Color();
  private roll = 0;
  private lastD = -1e9;
  squash = 0;

  constructor(p: Palette) {
    const rng = createRng(99);
    const g = new THREE.IcosahedronGeometry(1, 9);
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.coreU);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        uniform float uRoll; varying float vH;
        float h3(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
        .replace('#include <begin_vertex>', `
          float c = cos(uRoll), sn = sin(uRoll);
          vec3 rp = vec3(position.x, position.y*c - position.z*sn, position.y*sn + position.z*c);
          float n = n3(rp*3.1 + 11.0)*0.52 + n3(rp*8.0 + 5.0)*0.4;
          vec3 transformed = position * (0.78 + n*0.52);
          // A breaking lip: the crest leans downhill.
          transformed.z -= max(0.0, transformed.y) * 0.34;
          vH = transformed.y;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow; uniform float uCold; uniform vec3 uHot; varying float vH;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb*uGlow + uHot*max(0.0, 0.55 - vH)*uGlow*0.5 + vec3(0.25,0.6,1.0)*uCold*0.35;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.80, 1.05, smoothstep(-0.1, 0.8, vH));');
    };
    this.core = new THREE.Mesh(g, mat);
    this.core.castShadow = true;
    this.core.receiveShadow = true;
    this.core.frustumCulled = false;
    this.body.add(this.core);

    const lump = new THREE.IcosahedronGeometry(1, 0);
    const q = lump.getAttribute('position');
    for (let i = 0; i < q.count; i += 1) { const k = 0.82 + 0.36 * Math.abs(Math.sin(q.getX(i) * 9 + q.getY(i) * 17 + q.getZ(i) * 5)); q.setXYZ(i, q.getX(i) * k, q.getY(i) * k, q.getZ(i) * k); }
    lump.computeVertexNormals();
    this.chunkMat = new THREE.MeshLambertMaterial();
    this.chunks = new THREE.InstancedMesh(lump, this.chunkMat, CHUNKS);
    this.chunks.castShadow = true;
    this.chunks.receiveShadow = true;
    this.chunks.frustumCulled = false;
    this.body.add(this.chunks);
    for (let i = 0; i < CHUNKS; i += 1) {
      const front = i < CHUNKS * 0.62;
      const u = (rng() * 2 - 1) * (rng() < 0.4 ? 1 : 0.8);
      this.spec.push({ u, ph: rng() * 6.28, k: front ? 0.92 + rng() * 0.22 : 1.02 + rng() * 0.5, s: front ? 0.09 + rng() * rng() * 0.17 : 0.035 + rng() * 0.07, sp: 0.7 + rng() * 0.6, o: rng() * 6.28 });
    }

    const tg = new THREE.BufferGeometry();
    this.tp = new Float32Array(SEG * CROSS * 3);
    this.tc = new Float32Array(SEG * CROSS * 3);
    tg.setAttribute('position', new THREE.BufferAttribute(this.tp, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.tc, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let s = 0; s < SEG - 1; s += 1) for (let c = 0; c < CROSS - 1; c += 1) { const a = s * CROSS + c; const b = a + CROSS; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    this.trail.receiveShadow = true;
    this.trail.frustumCulled = false;
    this.root.add(this.body, this.trail);
    this.setPalette(p);
  }

  setPalette(p: Palette): void {
    this.core.material.color.set(p.key === 'magma' ? '#5a3550' : p.body[1]);
    this.coreU.uGlow.value = p.key === 'magma' ? 0.35 : 0.05;
    this.coreU.uHot.value.set(p.key === 'magma' ? '#ff5a12' : p.body[0]);
    const c = new THREE.Color();
    for (let i = 0; i < CHUNKS; i += 1) this.chunks.setColorAt(i, c.set(p.body[i % p.body.length]));
    if (this.chunks.instanceColor) this.chunks.instanceColor.needsUpdate = true;
    this.chunkMat.emissive.set(p.key === 'magma' ? '#ff5a12' : '#ffffff');
    this.chunkMat.emissiveIntensity = p.key === 'magma' ? 0.55 : 0.06;
    this.cMid.set(p.trail);
    this.cEdge.set(p.trailEdge);
    this.trail.material.emissive.set(p.key === 'magma' ? '#c23a08' : '#000000');
    this.trail.material.emissiveIntensity = p.key === 'magma' ? 0.6 : 0;
  }

  reset(): void { this.pts.length = 0; this.lastD = -1e9; this.roll = 0; this.squash = 0; }

  get rollAngle(): number { return this.roll; }

  update(dt: number, s: { x: number; d: number; r: number; speed: number; vx: number; surge: number; cold: boolean; dead: number }, t: number): void {
    const { r } = s;
    const rollSpeed = Math.min(9, (s.speed / r) * 0.9);
    this.roll += rollSpeed * dt;
    this.squash = Math.max(0, this.squash - dt * 3.2);
    const gy = groundHeight(s.x, s.d);
    // Pitch the body with the slope.
    const slope = Math.atan2(groundHeight(s.x, s.d - r) - groundHeight(s.x, s.d + r), 2 * r);
    this.body.position.set(s.x, gy, -s.d);
    this.body.rotation.set(-slope, THREE.MathUtils.clamp(-s.vx * 0.016, -0.4, 0.4), 0);
    const sq = Math.sin(this.squash * Math.PI) * 0.16;
    const live = 1 - s.dead;
    this.core.scale.set(r * (1.3 + sq) * live + 0.01, r * (1.0 - sq) * live + 0.01, r * (0.98 + s.surge * 0.22) * live + 0.01);
    this.core.position.y = -0.05 * r;
    this.coreU.uRoll.value = -this.roll * 0.8;
    this.coreU.uCold.value += ((s.cold ? 1 : 0) - this.coreU.uCold.value) * Math.min(1, dt * 6);

    for (let i = 0; i < CHUNKS; i += 1) {
      const c = this.spec[i];
      const a = c.ph + this.roll * c.sp;
      const wide = Math.sqrt(Math.max(0.04, 1 - c.u * c.u * 0.86));
      const rr = r * wide * c.k * live;
      const y = Math.sin(a) * rr * 0.92;
      const low = y < 0;
      // The lower half runs along the ground in front instead of underneath.
      const z = -Math.cos(a) * rr * 0.98 - Math.max(0, y) * 0.34 - (low ? r * 0.12 : 0);
      this.dummy.position.set(c.u * r * 1.42 * live, low ? r * 0.06 : y, z);
      this.dummy.rotation.set(-a * 1.3, c.o, a * 0.7);
      const size = r * c.s * (low ? 0.8 : 1) * live * (1 + s.surge * 0.25) + 0.001;
      this.dummy.scale.set(size, size * 0.9, size);
      this.dummy.updateMatrix();
      this.chunks.setMatrixAt(i, this.dummy.matrix);
    }
    this.chunks.instanceMatrix.needsUpdate = true;
    void t;
    this.updateTrail(s.x, s.d, r * live);
  }

  private updateTrail(x: number, d: number, r: number): void {
    if (d - this.lastD > STEP || this.pts.length === 0) {
      this.pts.unshift({ x, d, r });
      if (this.pts.length > SEG) this.pts.pop();
      this.lastD = d;
    } else { this.pts[0] = { x, d, r }; }
    const n = this.pts.length;
    for (let s = 0; s < SEG; s += 1) {
      const p = this.pts[Math.min(s, n - 1)];
      for (let c = 0; c < CROSS; c += 1) {
        const u = (c / (CROSS - 1)) * 2 - 1;
        const au = Math.abs(u);
        const px = p.x + u * p.r * 1.12;
        const edge = au > 0.9 ? 0 : au > 0.5 ? 1 : 0;
        const wob = Math.sin(p.d * 1.7 + c * 2.3) * 0.12;
        // The ripple only ever adds height, or the ground would show through behind a big wave.
        const h = 0.12 + p.r * 0.02 + edge * (0.16 + p.r * 0.075) + (wob + 0.12) * (0.3 + p.r * 0.08) - (au > 0.9 ? 0.45 + p.r * 0.05 : 0);
        const i = (s * CROSS + c) * 3;
        this.tp[i] = px;
        this.tp[i + 1] = groundHeight(px, p.d) + h;
        this.tp[i + 2] = -p.d;
        const k = edge ? this.cEdge : this.cMid;
        this.tc[i] = k.r; this.tc[i + 1] = k.g; this.tc[i + 2] = k.b;
      }
    }
    const g = this.trail.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
