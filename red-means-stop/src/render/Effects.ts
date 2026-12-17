import * as THREE from 'three';
import { radialTexture } from './Materials';

interface Puff {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  size: number; grow: number;
  r: number; g: number; b: number; a: number;
  add: boolean;
}

interface Chunk {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  wx: number; wy: number; wz: number;
  life: number; s: number;
  r: number; g: number; b: number;
}

interface Mark { x: number; z: number; h: number; life: number; len: number }

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** Pooled instanced VFX: smoke/dust puffs, sparks, debris chunks, skid marks and ripple rings. */
export class Effects {
  group = new THREE.Group();
  private puffs: Puff[] = [];
  private chunks: Chunk[] = [];
  private marks: Mark[] = [];
  private puffMesh: THREE.InstancedMesh;
  private addMesh: THREE.InstancedMesh;
  private chunkMesh: THREE.InstancedMesh;
  private markMesh: THREE.InstancedMesh;
  private ringMesh: THREE.InstancedMesh;
  private rings: { x: number; z: number; life: number; max: number; size: number; color: THREE.Color }[] = [];
  private tex: THREE.Texture;
  private maxPuffs = 600;
  private maxChunks = 260;
  private maxMarks = 220;
  quality = 1;

  constructor() {
    this.group.name = 'effects';
    this.tex = radialTexture('rgba(255,255,255,0.95)', 'rgba(255,255,255,0)', 64);
    const plane = new THREE.PlaneGeometry(1, 1);
    const puffMat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, vertexColors: false });
    puffMat.onBeforeCompile = (sh) => {
      // per-instance alpha packed into instanceColor brightness is awkward; use a dedicated attribute
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float iAlpha;\nvarying float vAlpha;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = iAlpha;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
        .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vAlpha;');
    };
    const addMat = puffMat.clone();
    addMat.blending = THREE.AdditiveBlending;
    addMat.toneMapped = false;
    addMat.onBeforeCompile = puffMat.onBeforeCompile;
    this.puffMesh = this.mkInst(plane.clone(), puffMat, this.maxPuffs, true);
    this.addMesh = this.mkInst(plane.clone(), addMat, 200, true);
    this.puffMesh.renderOrder = 9;
    this.addMesh.renderOrder = 10;
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.chunkMesh = this.mkInst(box, new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 }), this.maxChunks, false);
    this.chunkMesh.castShadow = true;
    const markGeo = new THREE.PlaneGeometry(1, 1);
    markGeo.rotateX(-Math.PI / 2);
    const markMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1c, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    markMat.onBeforeCompile = puffMat.onBeforeCompile;
    this.markMesh = this.mkInst(markGeo, markMat, this.maxMarks, true);
    this.markMesh.renderOrder = 1;
    const ringGeo = new THREE.RingGeometry(0.82, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    ringMat.onBeforeCompile = puffMat.onBeforeCompile;
    this.ringMesh = this.mkInst(ringGeo, ringMat, 40, true);
    this.ringMesh.renderOrder = 6;
  }

  private mkInst(g: THREE.BufferGeometry, m: THREE.Material, n: number, alpha: boolean) {
    if (alpha) g.setAttribute('iAlpha', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
    const im = new THREE.InstancedMesh(g, m, n);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    im.count = 0;
    im.frustumCulled = false;
    this.group.add(im);
    return im;
  }

  smoke(x: number, y: number, z: number, opts: Partial<{ n: number; color: number; size: number; spread: number; rise: number; life: number; alpha: number }> = {}) {
    const n = Math.max(1, Math.round((opts.n ?? 6) * this.quality));
    _c.setHex(opts.color ?? 0x9a9a9a);
    for (let i = 0; i < n; i++) {
      if (this.puffs.length >= this.maxPuffs) this.puffs.shift();
      const sp = opts.spread ?? 1;
      const life = (opts.life ?? 2.2) * (0.7 + Math.random() * 0.6);
      this.puffs.push({
        x: x + (Math.random() - 0.5) * sp, y, z: z + (Math.random() - 0.5) * sp,
        vx: (Math.random() - 0.5) * sp * 1.2, vy: (opts.rise ?? 1.6) * (0.6 + Math.random() * 0.8), vz: (Math.random() - 0.5) * sp * 1.2,
        life, max: life, size: (opts.size ?? 1.4) * (0.7 + Math.random() * 0.6), grow: 1.4,
        r: _c.r, g: _c.g, b: _c.b, a: opts.alpha ?? 0.55, add: false,
      });
    }
  }

  dust(x: number, z: number, n = 8, color = 0xc9b48f) {
    this.smoke(x, 0.3, z, { n, color, size: 1.1, spread: 2.2, rise: 0.5, life: 1.3, alpha: 0.45 });
  }

  sparks(x: number, y: number, z: number, n = 14) {
    const k = Math.round(n * this.quality);
    for (let i = 0; i < k; i++) {
      if (this.puffs.length >= this.maxPuffs) this.puffs.shift();
      const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 7;
      this.puffs.push({
        x, y, z, vx: Math.cos(a) * sp, vy: 2 + Math.random() * 5, vz: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.3, max: 0.6, size: 0.32, grow: -0.6,
        r: 2.4, g: 1.5, b: 0.5, a: 1, add: true,
      });
    }
  }

  flash(x: number, y: number, z: number, size = 5, color = 0xfff0c0) {
    if (this.puffs.length >= this.maxPuffs) this.puffs.shift();
    _c.setHex(color);
    this.puffs.push({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.18, max: 0.18, size, grow: 3, r: _c.r * 2, g: _c.g * 2, b: _c.b * 2, a: 0.9, add: true });
  }

  debris(x: number, y: number, z: number, n: number, colors: number[], power = 1) {
    const k = Math.round(n * this.quality);
    for (let i = 0; i < k; i++) {
      if (this.chunks.length >= this.maxChunks) this.chunks.shift();
      _c.setHex(colors[i % colors.length]);
      const a = Math.random() * Math.PI * 2, sp = (2 + Math.random() * 5) * power;
      this.chunks.push({
        x, y, z, vx: Math.cos(a) * sp, vy: (2.5 + Math.random() * 4) * power, vz: Math.sin(a) * sp,
        rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
        wx: (Math.random() - 0.5) * 14, wy: (Math.random() - 0.5) * 14, wz: (Math.random() - 0.5) * 14,
        life: 3 + Math.random() * 2, s: 0.12 + Math.random() * 0.22, r: _c.r, g: _c.g, b: _c.b,
      });
    }
  }

  skid(x: number, z: number, h: number, len = 1.2) {
    if (this.marks.length >= this.maxMarks) this.marks.shift();
    this.marks.push({ x, z, h, life: 9, len });
  }

  ring(x: number, z: number, size: number, color: number, life = 0.8) {
    if (this.rings.length >= 40) this.rings.shift();
    this.rings.push({ x, z, life, max: life, size, color: new THREE.Color(color) });
  }

  update(dt: number, camera: THREE.Camera) {
    // puffs
    let np = 0, na = 0;
    const pa = this.puffMesh.geometry.getAttribute('iAlpha') as THREE.InstancedBufferAttribute;
    const aa = this.addMesh.geometry.getAttribute('iAlpha') as THREE.InstancedBufferAttribute;
    let w = 0;
    for (const p of this.puffs) {
      p.life -= dt;
      if (p.life <= 0) continue;
      this.puffs[w++] = p;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.add) p.vy -= 12 * dt; else { p.vx *= 1 - dt * 0.8; p.vz *= 1 - dt * 0.8; p.vy *= 1 - dt * 0.4; }
      const t = 1 - p.life / p.max;
      const size = Math.max(0.01, p.size * (1 + p.grow * t));
      _p.set(p.x, p.y, p.z);
      _s.set(size, size, size);
      _m.compose(_p, camera.quaternion, _s);
      const alpha = p.a * (p.add ? 1 - t : Math.min(1, t * 6) * (1 - t));
      if (p.add) {
        if (na >= 200) continue;
        this.addMesh.setMatrixAt(na, _m);
        _c.setRGB(p.r, p.g, p.b);
        this.addMesh.setColorAt(na, _c);
        aa.setX(na, alpha);
        na++;
      } else {
        this.puffMesh.setMatrixAt(np, _m);
        _c.setRGB(p.r, p.g, p.b);
        this.puffMesh.setColorAt(np, _c);
        pa.setX(np, alpha);
        np++;
      }
    }
    this.puffs.length = w;
    this.puffMesh.count = np;
    this.addMesh.count = na;
    for (const im of [this.puffMesh, this.addMesh]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    pa.needsUpdate = true;
    aa.needsUpdate = true;
    // chunks
    w = 0;
    for (const c of this.chunks) {
      c.life -= dt;
      if (c.life <= 0) continue;
      this.chunks[w++] = c;
      c.vy -= 18 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      if (c.y < c.s * 0.5 + 0.05) {
        c.y = c.s * 0.5 + 0.05;
        c.vy = Math.abs(c.vy) * 0.3;
        c.vx *= 0.6; c.vz *= 0.6;
        c.wx *= 0.6; c.wy *= 0.6; c.wz *= 0.6;
      }
      c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt;
    }
    this.chunks.length = w;
    for (let i = 0; i < w; i++) {
      const c = this.chunks[i];
      const fade = Math.min(1, c.life / 0.6);
      _p.set(c.x, c.y, c.z);
      _q.setFromEuler(_e.set(c.rx, c.ry, c.rz));
      _s.set(c.s * fade, c.s * 0.6 * fade, c.s * 1.3 * fade);
      _m.compose(_p, _q, _s);
      this.chunkMesh.setMatrixAt(i, _m);
      _c.setRGB(c.r, c.g, c.b);
      this.chunkMesh.setColorAt(i, _c);
    }
    this.chunkMesh.count = w;
    this.chunkMesh.instanceMatrix.needsUpdate = true;
    if (this.chunkMesh.instanceColor) this.chunkMesh.instanceColor.needsUpdate = true;
    // skid marks
    const ma = this.markMesh.geometry.getAttribute('iAlpha') as THREE.InstancedBufferAttribute;
    w = 0;
    for (const m of this.marks) {
      m.life -= dt;
      if (m.life <= 0) continue;
      this.marks[w++] = m;
    }
    this.marks.length = w;
    for (let i = 0; i < w; i++) {
      const m = this.marks[i];
      _p.set(m.x, 0.06, m.z);
      _q.setFromEuler(_e.set(0, m.h, 0));
      _s.set(0.3, 1, m.len);
      _m.compose(_p, _q, _s);
      this.markMesh.setMatrixAt(i, _m);
      ma.setX(i, Math.min(0.55, m.life / 4));
    }
    this.markMesh.count = w;
    this.markMesh.instanceMatrix.needsUpdate = true;
    ma.needsUpdate = true;
    // rings
    const ra = this.ringMesh.geometry.getAttribute('iAlpha') as THREE.InstancedBufferAttribute;
    w = 0;
    for (const r of this.rings) {
      r.life -= dt;
      if (r.life <= 0) continue;
      this.rings[w++] = r;
    }
    this.rings.length = w;
    for (let i = 0; i < w; i++) {
      const r = this.rings[i];
      const t = 1 - r.life / r.max;
      const s = r.size * (0.4 + t * 0.9);
      _p.set(r.x, 0.12, r.z);
      _q.identity();
      _s.set(s, 1, s);
      _m.compose(_p, _q, _s);
      this.ringMesh.setMatrixAt(i, _m);
      _c.copy(r.color).multiplyScalar(1.6);
      this.ringMesh.setColorAt(i, _c);
      ra.setX(i, 1 - t);
    }
    this.ringMesh.count = w;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    ra.needsUpdate = true;
  }

  clear() {
    this.puffs.length = 0;
    this.chunks.length = 0;
    this.marks.length = 0;
    this.rings.length = 0;
  }

  dispose() {
    for (const im of [this.puffMesh, this.addMesh, this.chunkMesh, this.markMesh, this.ringMesh]) {
      im.geometry.dispose();
      (im.material as THREE.Material).dispose();
      im.dispose();
    }
    this.tex.dispose();
  }
}
