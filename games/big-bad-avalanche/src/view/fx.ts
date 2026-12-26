import * as THREE from 'three';
import { groundHeight, halfWidthAt } from '../sim/terrain';
import type { Palette } from './palette';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; s: number; t: number; life: number; g: number; spin: number; coin: boolean }
const MAX = 420;
const RINGS = 90;

/** Opaque, shrinking low-poly puffs, debris, coins and the danger rings. */
export class FxView {
  readonly root = new THREE.Group();
  private readonly puffs: THREE.InstancedMesh;
  private readonly coins: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly billow: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly bs: { x: number; y: number; z: number; vx: number; vy: number; vz: number; s: number; t: number; life: number; r: number }[] = [];
  private billowDebt = 0;
  private readonly ringMat = new THREE.MeshBasicMaterial({ color: '#ff2b2b', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  private readonly flakes: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly ps: P[] = [];
  private readonly col: THREE.Color[] = [];
  private readonly dummy = new THREE.Object3D();
  private p: Palette;
  /** 0..1, lowered on weak devices. */
  density = 1;

  constructor(p: Palette) {
    this.p = p;
    const g = new THREE.IcosahedronGeometry(1, 0);
    this.puffs = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial(), MAX);
    this.puffs.frustumCulled = false;
    this.puffs.setColorAt(0, new THREE.Color());
    this.coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.3, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#ffc52e', emissive: '#ff9d1e', emissiveIntensity: 0.45 }), 90);
    this.coins.frustumCulled = false;
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.86, 1, 28).rotateX(-Math.PI / 2), this.ringMat, RINGS);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 2;
    this.billow = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial(), 80);
    this.billow.geometry.computeVertexNormals();
    this.billow.frustumCulled = false;
    const n = 260;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 1) pos[i] = Math.random();
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.flakes = new THREE.Points(fg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uB: { value: 40 }, uA: { value: 1 }, uUp: { value: 0 }, uCol: { value: new THREE.Color('#fff') }, uPx: { value: 1 } },
      vertexShader: `uniform float uT,uB,uUp,uPx; uniform vec3 uC; void main(){ vec3 b = vec3(uB*2.0,uB,uB*2.0); vec3 p = position*b; p.y += uT*(uUp>0.5?3.2:-4.5)*(0.7+position.x*0.6); p.x += sin(uT*0.9+position.z*20.0)*1.6; p = mod(p - uC + b*0.5, b) - b*0.5 + uC; vec4 mv = viewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = uPx*(26.0+position.y*26.0)/max(1.0,-mv.z); }`,
      fragmentShader: `uniform float uA; uniform vec3 uCol; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(uCol, uA*smoothstep(0.5,0.3,d));
        #include <colorspace_fragment>
      }`,
    }));
    this.flakes.frustumCulled = false;
    this.root.add(this.billow, this.puffs, this.coins, this.rings, this.flakes);
    this.setPalette(p);
  }

  setPalette(p: Palette): void {
    this.p = p;
    (this.flakes.material.uniforms.uCol.value as THREE.Color).set(p.key === 'magma' ? '#ffb14a' : '#ffffff');
    this.flakes.material.uniforms.uUp.value = p.key === 'magma' ? 1 : 0;
    this.billow.material.color.set(p.puff[0]);
    this.billow.material.emissive.set(p.key === 'magma' ? '#ff5a12' : p.puff[1]);
    this.billow.material.emissiveIntensity = p.key === 'magma' ? 0.5 : 0.16;
    (this.puffs.material as THREE.MeshLambertMaterial).emissive.set(p.key === 'magma' ? '#ff6a18' : '#ffffff');
    (this.puffs.material as THREE.MeshLambertMaterial).emissiveIntensity = p.key === 'magma' ? 0.4 : 0.05;
  }

  reset(): void { this.ps.length = 0; this.col.length = 0; this.bs.length = 0; }

  /** Powder clouds rolling off both flanks. They stay low and outside so the slope ahead is never covered. */
  cloud(x: number, z: number, r: number, speed: number, rate: number, dt: number): void {
    this.billowDebt += rate * dt * (0.5 + this.density * 0.5);
    while (this.billowDebt >= 1) {
      this.billowDebt -= 1;
      if (this.bs.length >= 78) this.bs.shift();
      const side = Math.random() < 0.5 ? 1 : -1;
      this.bs.push({ x: x + side * r * (0.95 + Math.random() * 0.35), y: r * (0.08 + Math.random() * 0.18), z: z + r * (Math.random() * 0.7 - 0.3), vx: side * r * (0.5 + Math.random() * 0.6), vy: r * (0.5 + Math.random() * 0.45), vz: -speed * (0.45 + Math.random() * 0.2), s: r * (0.14 + Math.random() * Math.random() * 0.32), t: 0, life: 0.45 + Math.random() * 0.6, r: Math.random() * 6 });
    }
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, s: number, life: number, color: string, g = 22, coin = false): void {
    if (this.ps.length >= MAX) { this.ps.shift(); this.col.shift(); }
    this.ps.push({ x, y, z, vx, vy, vz, s, t: 0, life, g, spin: Math.random() * 6, coin });
    this.col.push(new THREE.Color(color));
  }

  burst(x: number, y: number, z: number, size: number, n: number, colors: string[], push: number): void {
    const k = Math.ceil(n * this.density);
    for (let i = 0; i < k; i += 1) {
      const a = Math.random() * 6.28;
      const v = (2 + Math.random() * 4) * (0.6 + size * 0.34);
      this.spawn(x + Math.cos(a) * size * 0.4, y + Math.random() * size * 0.6, z + Math.sin(a) * size * 0.4, Math.cos(a) * v, (3 + Math.random() * 6) * (0.6 + size * 0.16), Math.sin(a) * v * 0.6 - push * (0.5 + Math.random() * 0.4), size * (0.14 + Math.random() * 0.2), 0.45 + Math.random() * 0.45, colors[Math.floor(Math.random() * colors.length)]);
    }
  }

  coinBurst(x: number, y: number, z: number, size: number, n: number, push: number): void {
    const k = Math.min(12, Math.ceil(n * this.density));
    for (let i = 0; i < k; i += 1) this.spawn(x, y, z, (Math.random() - 0.5) * 9 * (0.6 + size * 0.1), 8 + Math.random() * 6 + size * 0.5, -push * (0.75 + Math.random() * 0.2), 0.22 + size * 0.06, 0.6 + Math.random() * 0.3, '#ffc52e', 26, true);
  }

  /** Powder thrown up by the front and sides of the wave. */
  spray(x: number, z: number, r: number, speed: number, vx: number, rate: number, dt: number): void {
    const n = rate * dt * this.density;
    let k = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    while (k > 0) {
      k -= 1;
      const side = Math.random() < 0.5 + THREE.MathUtils.clamp(vx * 0.02, -0.35, 0.35) ? -1 : 1;
      const px = x + side * r * (0.75 + Math.random() * 0.5);
      const pz = z - r * (Math.random() * 1.1 - 0.35);
      this.spawn(px, groundHeight(px, -pz) + r * 0.1, pz, side * (2 + Math.random() * 4) * (0.7 + r * 0.12), 2.5 + Math.random() * 3 + r * 0.35, -speed * (0.35 + Math.random() * 0.35), r * (0.07 + Math.random() * 0.13), 0.4 + Math.random() * 0.4, this.p.puff[Math.floor(Math.random() * this.p.puff.length)], 16);
    }
  }

  update(dt: number, t: number, cam: THREE.Vector3, cold: number, px: number): void {
    let n = 0;
    let c = 0;
    for (let i = this.ps.length - 1; i >= 0; i -= 1) {
      const p = this.ps[i];
      p.t += dt;
      if (p.t >= p.life) { this.ps.splice(i, 1); this.col.splice(i, 1); continue; }
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const floor = groundHeight(p.x, -p.z) + p.s * 0.4;
      if (p.y < floor) { p.y = floor; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.85; }
      const k = p.t / p.life;
      const s = p.s * (k < 0.2 ? 0.6 + k * 2 : 1 - (k - 0.2) / 0.8);
      this.dummy.position.set(p.x, p.y, p.z);
      if (p.coin) {
        if (c >= 90) continue;
        this.dummy.rotation.set(0, p.spin + t * 12, 0);
        this.dummy.scale.setScalar(p.s * (k < 0.75 ? 1 : 1 - (k - 0.75) * 4) + 0.001);
        this.dummy.updateMatrix();
        this.coins.setMatrixAt(c, this.dummy.matrix);
        c += 1;
      } else {
        this.dummy.rotation.set(p.spin + p.t * 5, p.spin * 2, p.t * 4);
        this.dummy.scale.setScalar(Math.max(0.001, s));
        this.dummy.updateMatrix();
        this.puffs.setMatrixAt(n, this.dummy.matrix);
        this.puffs.setColorAt(n, this.col[i]);
        n += 1;
      }
    }
    let b = 0;
    for (let i = this.bs.length - 1; i >= 0; i -= 1) {
      const q = this.bs[i];
      q.t += dt;
      if (q.t >= q.life) { this.bs.splice(i, 1); continue; }
      const k = q.t / q.life;
      q.x += q.vx * dt; q.y += q.vy * (1 - k) * dt; q.z += q.vz * (1 - k * 0.7) * dt;
      const s = q.s * Math.sin(Math.min(1, k * 1.05 + 0.12) * Math.PI) * 1.25;
      this.dummy.position.set(q.x, groundHeight(q.x, -q.z) + q.y, q.z);
      this.dummy.rotation.set(q.r + q.t * 2, q.r, 0);
      this.dummy.scale.set(s, s * 0.86, s);
      this.dummy.updateMatrix();
      this.billow.setMatrixAt(b, this.dummy.matrix);
      b += 1;
    }
    this.billow.count = b;
    this.billow.visible = b > 0;
    this.billow.instanceMatrix.needsUpdate = true;
    this.puffs.count = n;
    this.puffs.visible = n > 0;
    this.puffs.instanceMatrix.needsUpdate = true;
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true;
    this.coins.count = c;
    this.coins.visible = c > 0;
    this.coins.instanceMatrix.needsUpdate = true;
    const u = this.flakes.material.uniforms;
    u.uT.value = t;
    (u.uC.value as THREE.Vector3).copy(cam);
    u.uA.value = cold;
    u.uPx.value = px;
    this.flakes.visible = cold > 0.03;
  }

  private rn = 0;
  beginRings(): void { this.rn = 0; }
  ring(x: number, d: number, rad: number, pulse: number): void {
    if (this.rn >= RINGS || Math.abs(x) > halfWidthAt(d) + 6) return;
    const s = rad * 1.18 * (1 + pulse * 0.07) + 0.35;
    const y = groundHeight(x, d);
    const sl = Math.atan2(groundHeight(x, d - s) - groundHeight(x, d + s), 2 * s);
    this.dummy.position.set(x, y + 0.28 + Math.abs(Math.sin(sl)) * 0.3, -d);
    this.dummy.rotation.set(-sl, 0, 0);
    this.dummy.scale.set(s, 1, s);
    this.dummy.updateMatrix();
    this.rings.setMatrixAt(this.rn, this.dummy.matrix);
    this.rn += 1;
  }
  endRings(): void {
    this.rings.count = this.rn;
    this.rings.visible = this.rn > 0;
    this.rings.instanceMatrix.needsUpdate = true;
  }
}
