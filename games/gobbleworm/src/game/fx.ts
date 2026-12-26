import * as THREE from 'three';

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; s: number; t: number; life: number; kind: 0 | 1 }
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
const rr = (a: number, b: number): number => a + Math.random() * (b - a); // cosmetic only, so not seeded

class Pool {
  mesh: THREE.InstancedMesh; parts: Part[]; next = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, private grav: number, private bounce: boolean) {
    this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.frustumCulled = false;
    this.parts = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, s: 0, t: 1, life: 0, kind: 0 as const }));
    for (let i = 0; i < n; i++) { this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); this.mesh.setColorAt(i, C.setHex(0xffffff)); }
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, s: number, life: number, color: number): void {
    const i = this.next; this.next = (i + 1) % this.parts.length;
    Object.assign(this.parts[i], { x, y, z, vx, vy, vz, s, life, t: 0, r: rr(0, 6) });
    this.mesh.setColorAt(i, C.setHex(color)); this.mesh.instanceColor!.needsUpdate = true;
  }
  update(dt: number, grow: boolean): void {
    this.parts.forEach((p, i) => {
      if (p.t >= p.life) return;
      p.t += dt; const k = p.t / p.life;
      if (k >= 1) { this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); return; }
      p.vy -= this.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += dt * 8;
      if (this.bounce && p.y < p.s * 0.4 && p.vy < 0) { p.y = p.s * 0.4; p.vy *= -0.38; p.vx *= 0.6; p.vz *= 0.6; }
      const s = grow ? p.s * Math.sin(Math.min(1, k * 1.25 + 0.2) * Math.PI) * 1.15 : p.s * (k > 0.7 ? (1 - k) / 0.3 : 1);
      M.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E.set(grow ? 0 : p.r, p.r * 0.7, 0)), S.setScalar(Math.max(0, s))); this.mesh.setMatrixAt(i, M);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
interface Ring { m: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; t: number; life: number; r: number }

export class Fx {
  group = new THREE.Group(); quiet = false;
  private chips: Pool; private dust: Pool; private coins: Pool; private rings: Ring[] = [];
  constructor() {
    const lam = (): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ flatShading: true });
    this.chips = new Pool(new THREE.BoxGeometry(1, 0.7, 0.8), lam(), 300, 26, true);
    this.dust = new Pool(new THREE.IcosahedronGeometry(1, 1), lam(), 110, -1.5, false);
    this.coins = new Pool(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ emissive: 0x7a5200, flatShading: true }), 90, 24, true);
    this.group.add(this.chips.mesh, this.dust.mesh, this.coins.mesh);
    const g = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })); m.visible = false; this.group.add(m); this.rings.push({ m, t: 1, life: 0, r: 1 }); }
  }
  burst(x: number, y: number, z: number, n: number, color: number, size: number, power: number, spread = 0.5): void {
    if (this.quiet) return;
    for (let i = 0; i < n; i++) { const a = rr(0, 6.28), v = rr(0.3, 1) * power; this.chips.emit(x + rr(-spread, spread), y + rr(0, spread), z + rr(-spread, spread), Math.cos(a) * v * 0.6, v * 1.1 + 2, Math.sin(a) * v * 0.6, size * rr(0.5, 1.2), rr(0.6, 1.2), i % 4 === 3 ? 0xffffff : color); }
  }
  puff(x: number, z: number, n: number, color: number, size: number, power: number): void {
    if (this.quiet) return;
    for (let i = 0; i < n; i++) { const a = i / n * 6.28 + rr(0, 0.5), v = rr(0.6, 1) * power; this.dust.emit(x + Math.cos(a) * size, 0.2, z + Math.sin(a) * size, Math.cos(a) * v, rr(0.6, 2), Math.sin(a) * v, size * rr(0.45, 0.9), rr(0.35, 0.75), color); }
  }
  gold(x: number, y: number, z: number, n: number, size = 0.5): void {
    if (this.quiet) return;
    for (let i = 0; i < n; i++) { const a = rr(0, 6.28), v = rr(1, 5); this.coins.emit(x, y + 0.5, z, Math.cos(a) * v, rr(7, 12), Math.sin(a) * v, size, rr(0.6, 1), 0xffcc33); }
  }
  ring(x: number, z: number, r: number, color: number, life = 0.45): void {
    if (this.quiet) return;
    const q = this.rings.reduce((a, b) => (a.t / (a.life || 1) > b.t / (b.life || 1) ? a : b)); q.t = 0; q.life = life; q.r = r; q.m.position.set(x, 0.12, z); q.m.material.color.setHex(color); q.m.visible = true;
  }
  update(dt: number): void {
    this.chips.update(dt, false); this.dust.update(dt, true); this.coins.update(dt, false);
    for (const q of this.rings) { if (!q.m.visible) continue; q.t += dt; const k = q.t / q.life; if (k >= 1) { q.m.visible = false; continue; } q.m.scale.setScalar(q.r * (0.25 + 0.75 * (1 - (1 - k) ** 3))); q.m.material.opacity = 0.75 * (1 - k); }
  }
}
