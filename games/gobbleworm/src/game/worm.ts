import * as THREE from 'three';
import { edgeDist } from './world';

export interface Skin { id: string; a: number; b: number; belly: number; fin: number; cost: number; glow?: number }
export const SKINS: Skin[] = [
  { id: 'grape', a: 0x6a3fd8, b: 0x35d0ba, belly: 0xffe08a, fin: 0xff8a2e, cost: 0 },
  { id: 'mango', a: 0xff9a2e, b: 0xffc53d, belly: 0xfff0c0, fin: 0xe2483d, cost: 3 },
  { id: 'candy', a: 0xff4f86, b: 0xffffff, belly: 0xffd9e4, fin: 0x35c8d0, cost: 6 },
  { id: 'glacier', a: 0x3fa9f0, b: 0x8fdcff, belly: 0xffffff, fin: 0x2b5fc4, cost: 10 },
  { id: 'bumble', a: 0x2f3440, b: 0xffc933, belly: 0xffe99a, fin: 0xffffff, cost: 15 },
  { id: 'magma', a: 0x4a2230, b: 0xff5226, belly: 0xffb545, fin: 0xffc933, cost: 22, glow: 0.35 },
  { id: 'royal', a: 0xffcf3a, b: 0xffe88c, belly: 0xffffff, fin: 0xd0364f, cost: 35, glow: 0.18 },
];
const MAXSEG = 44, STEP = 0.2;
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), D = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), C = new THREE.Color();

export class Worm {
  group = new THREE.Group(); head = new THREE.Group();
  x = 0; z = 40; y = 0; dirX = 0; dirZ = -1; r = 1.15; viewR = 1.15; segs = 9;
  leapT = -1; leapDur = 0.9; leapH = 4; cool = 0; speed = 0; dist = 0; chomp = 0; blink = 0; hurtT = 0; moving = 0;
  private path: number[] = []; // x,y,z triples, newest first via ring
  private n = 0;
  private body: THREE.InstancedMesh; private fins: THREE.InstancedMesh; private mounds: THREE.InstancedMesh;
  private jaw = new THREE.Group(); private top = new THREE.Group(); private pupils: THREE.Mesh[] = []; private lids: THREE.Mesh[] = [];
  private mats: Record<'a' | 'b' | 'belly' | 'fin', THREE.MeshStandardMaterial>;
  private bodyMat: THREE.MeshStandardMaterial; private moundMat = new THREE.MeshLambertMaterial({ flatShading: true });
  private pitch = 0; private skin = SKINS[0];

  constructor() {
    const std = (c: number, rough = 0.45): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
    this.mats = { a: std(0), b: std(0), belly: std(0), fin: std(0, 0.6) };
    const dark = std(0x5a1030, 0.8), tongue = std(0xff5a78), white = std(0xffffff, 0.25), black = std(0x14131f, 0.15);
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = sx, sz = sx): THREE.Mesh => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; p.add(o); return o; };
    const sph = new THREE.SphereGeometry(1, 28, 18), up = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), disc = new THREE.CircleGeometry(1, 26), cone = new THREE.ConeGeometry(0.11, 0.3, 6);
    // Upper skull: hinged at the back so the mouth opens toward +z.
    this.top.position.set(0, 0.05, -0.75); this.jaw.position.copy(this.top.position);
    add(this.top, up, this.mats.a, 0, 0, 0.75, 1.12, 0.95, 1.38);
    const pal = add(this.top, disc, dark, 0, 0.005, 0.75, 1.08, 1.33, 1); pal.rotation.x = Math.PI / 2;
    const jaw = add(this.jaw, up, this.mats.belly, 0, 0, 0.75, 1.06, 0.55, 1.3); jaw.rotation.x = Math.PI;
    const fl = add(this.jaw, disc, dark, 0, -0.005, 0.75, 1.02, 1.25, 1); fl.rotation.x = -Math.PI / 2;
    add(this.jaw, sph, tongue, 0, 0.03, 0.95, 0.5, 0.16, 0.8);
    for (let i = 0; i < 9; i++) { const a = -1.25 + i * 0.3125, s = Math.sin(a), c = Math.cos(a); const t = add(this.top, cone, white, s * 0.96, -0.1, 0.75 + c * 1.18); t.rotation.x = Math.PI; if (i % 2) add(this.jaw, cone, white, s * 0.88, 0.1, 0.75 + c * 1.08, 0.85); }
    for (const s of [-1, 1]) {
      // Eyes sit high and look up-forward so the face reads from the overhead camera, even from behind.
      add(this.top, sph, white, s * 0.56, 0.98, 0.72, 0.52); const p = add(this.top, sph, black, s * 0.53, 1.27, 0.98, 0.27); this.pupils.push(p);
      add(p, sph, new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.32, 0.72, 0.2, 0.34);
      const lid = add(this.top, up, this.mats.a, s * 0.56, 0.98, 0.72, 0.56); this.lids.push(lid);
      const horn = add(this.top, cone, this.mats.fin, s * 1.0, 0.75, 0.1, 1.9, 2.4, 1.9); horn.rotation.z = -s * 0.75; horn.rotation.x = -0.4;
      add(this.top, sph, this.mats.b, s * 0.98, 0.18, 0.95, 0.2, 0.16, 0.26);
      add(this.top, sph, black, s * 0.17, 0.5, 2.0, 0.06, 0.05, 0.04);
    }
    const crest = new THREE.ConeGeometry(0.3, 0.85, 5);
    for (let i = 0; i < 3; i++) { const f = add(this.top, crest, this.mats.fin, 0, 0.98 - i * 0.05, 0.3 - i * 0.42, 0.45, 0.75 + i * 0.12, 0.9); f.rotation.x = -0.65; }
    add(this.head, sph, dark, 0, -0.02, -0.02, 0.94, 0.84, 0.72).castShadow = false; // throat hides the first body segment
    this.head.add(this.top, this.jaw);

    this.bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.45 });
    this.body = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 18, 12), this.bodyMat, MAXSEG);
    this.fins = new THREE.InstancedMesh(new THREE.ConeGeometry(0.34, 1, 5), this.mats.fin, MAXSEG);
    const mg = new THREE.DodecahedronGeometry(1, 0); this.mounds = new THREE.InstancedMesh(mg, this.moundMat, 150);
    for (const m of [this.body, this.fins, this.mounds]) { m.frustumCulled = false; m.castShadow = m !== this.mounds; }
    this.group.add(this.head, this.body, this.fins, this.mounds);
    this.setSkin(SKINS[0]); this.reset(0, 40);
  }
  setSkin(s: Skin): void {
    this.skin = s; this.mats.a.color.setHex(s.a); this.mats.b.color.setHex(s.b); this.mats.belly.color.setHex(s.belly); this.mats.fin.color.setHex(s.fin);
    for (const k of ['a', 'b'] as const) { this.mats[k].emissive.setHex(k === 'a' ? s.a : s.b); this.mats[k].emissiveIntensity = s.glow ?? 0.06; }
    for (let i = 0; i < MAXSEG; i++) this.body.setColorAt(i, C.setHex(i % 2 ? s.a : s.b));
    this.body.instanceColor!.needsUpdate = true;
  }
  setSoil(c: number): void { this.moundMat.color.setHex(c).multiplyScalar(1.08); }
  reset(x: number, z: number): void {
    this.x = x; this.z = z; this.dirX = 0; this.dirZ = -1; this.leapT = -1; this.cool = 0; this.dist = 0; this.speed = 0; this.y = 0; this.hurtT = 0;
    this.path = []; for (let i = 0; i < 400; i++) this.path.push(x, this.wave(-i * STEP), z + i * STEP);
    this.n = 0;
  }
  private wave(d: number): number { return this.r * (-0.62 + 0.8 * Math.sin(d / (this.r * 1.55))); }
  get airborne(): boolean { return this.leapT >= 0; }

  leap(): boolean { if (this.leapT >= 0 || this.cool > 0) return false; this.leapT = 0; this.leapDur = 0.78 + this.r * 0.05; this.leapH = 3.2 + this.r * 1.35; return true; }

  /** Returns true on the frame the worm lands. */
  update(dt: number, ix: number, iz: number, top: number, grip: number): boolean {
    let landed = false;
    this.cool = Math.max(0, this.cool - dt); this.hurtT = Math.max(0, this.hurtT - dt);
    const want = Math.hypot(ix, iz) > 0.1;
    if (want) {
      const cur = Math.atan2(this.dirX, this.dirZ), tgt = Math.atan2(ix, iz); let d = tgt - cur; d = Math.atan2(Math.sin(d), Math.cos(d));
      const turn = (this.airborne ? 3 : 8.5) * dt, a = cur + Math.max(-turn, Math.min(turn, d * (1 - Math.exp(-dt * 16)) * 1.6));
      this.dirX = Math.sin(a); this.dirZ = Math.cos(a);
    }
    // The worm never fully stops: standing still would feel broken in an eating game.
    const goal = (this.airborne ? top * 1.75 : (want ? top : top * 0.32)) * (this.airborne ? 1 : grip);
    this.speed += (goal - this.speed) * (1 - Math.exp(-dt * (goal > this.speed ? 9 : 6)));
    let nx = this.x + this.dirX * this.speed * dt, nz = this.z + this.dirZ * this.speed * dt;
    const lim = -1.4 - this.r * 0.5, e = edgeDist(nx, nz);
    if (e > lim) { // slide along the shore
      const h = 0.05, gx = edgeDist(nx + h, nz) - e, gz = edgeDist(nx, nz + h) - e, l = Math.hypot(gx, gz) || 1; nx -= gx / l * (e - lim); nz -= gz / l * (e - lim);
    }
    const moved = Math.hypot(nx - this.x, nz - this.z); this.x = nx; this.z = nz; this.dist += moved;
    if (this.airborne) {
      this.leapT += dt / this.leapDur;
      if (this.leapT >= 1) { this.leapT = -1; this.y = 0; landed = true; }
      else this.y = 4 * this.leapH * this.leapT * (1 - this.leapT);
    } else this.y += (this.r * 0.08 * Math.sin(this.dist / this.r) - this.y) * (1 - Math.exp(-dt * 12));
    this.n += moved;
    const by = this.airborne ? this.y - this.r * 0.1 : this.wave(this.dist);
    while (this.n >= STEP) { this.n -= STEP; this.path.unshift(this.x - this.dirX * this.n, by, this.z - this.dirZ * this.n); if (this.path.length > 3 * 900) this.path.length = 3 * 900; }
    const slope = this.airborne ? (1 - 2 * this.leapT) * 1.15 : 0.3;
    this.pitch += (slope - this.pitch) * (1 - Math.exp(-dt * 14));
    return landed;
  }

  pose(dt: number, time: number, hungry: number): void {
    this.viewR += (this.r - this.viewR) * (1 - Math.exp(-dt * 7));
    const R = this.viewR; this.chomp = Math.max(0, this.chomp - dt * 5.5);
    this.head.position.set(this.x, this.y + R * 0.12, this.z);
    this.head.rotation.set(-this.pitch, Math.atan2(this.dirX, this.dirZ), 0, 'YXZ');
    const sq = 1 + this.chomp * 0.12; this.head.scale.set(R * sq, R / Math.sqrt(sq), R * sq);
    const idle = 0.34 + Math.sin(time * 9) * 0.1, open = this.airborne ? 0.75 : this.chomp > 0 ? 0.1 + 0.7 * Math.abs(Math.sin(this.chomp * 5)) : idle;
    this.top.rotation.x = -open * 0.6; this.jaw.rotation.x = open * 0.55;
    this.blink -= dt; if (this.blink < -0.12) this.blink = 1.5 + Math.random() * 3;
    const shut = this.hurtT > 0 ? 1.3 : this.blink < 0 ? 1.9 : hungry * 0.3;
    this.lids.forEach((l) => { l.visible = shut > 1; l.rotation.x = -1.75 + shut; });
    this.pupils.forEach((p) => { p.position.y = 1.27 + Math.sin(time * 3) * 0.02; });
    // body
    const sp = 1.02 * R, L = this.segs; let mi = 0;
    for (let i = 0; i < MAXSEG; i++) {
      if (i >= L) { M.makeScale(0, 0, 0); this.body.setMatrixAt(i, M); this.fins.setMatrixAt(i, M); continue; }
      const d = (i + 0.85) * sp, k = Math.min(this.path.length / 3 - 2, Math.floor(d / STEP)) * 3, near = Math.max(0, 1 - i / 2.2);
      const px = this.path[k], pz = this.path[k + 2]; let py = this.path[k + 1];
      if (!this.airborne) py += (this.y - R * 0.12 - py) * near;
      const taper = i > L - 7 ? 0.32 + 0.68 * (L - i) / 7 : 1, pulse = 1 + 0.07 * Math.sin(time * 10 - i * 0.9), rr = R * 0.97 * taper * pulse;
      const kk = Math.max(0, k - 6); D.set(this.path[kk] - px, this.path[kk + 1] - py, this.path[kk + 2] - pz); if (D.lengthSq() < 1e-6) D.set(this.dirX, 0, this.dirZ); D.normalize();
      Q.setFromUnitVectors(Z, D);
      M.compose(P.set(px, py, pz), Q, S.set(rr, rr * 0.94, rr * 0.86)); this.body.setMatrixAt(i, M);
      if (i % 2 === 0) { M.compose(P.set(px, py + rr * 1.12, pz), Q.setFromUnitVectors(Z, D.set(D.x, 0, D.z).normalize()), S.set(rr * 0.55, rr * 0.75, rr * 1.1)); this.fins.setMatrixAt(i, M); } else { M.makeScale(0, 0, 0); this.fins.setMatrixAt(i, M); }
      // dirt collar where the body crosses the surface
      if (Math.abs(py) < rr && mi < 132) { const w = Math.sqrt(Math.max(0.05, 1 - (py / rr) ** 2)) * rr; for (const s of [-1, 1]) { const q = rr * (0.24 + ((i * 7 + (s > 0 ? 3 : 0)) % 5) * 0.035); M.makeScale(q * 1.2, q * 0.8, q * 1.2).setPosition(px + this.dirZish(k) * s * (w + q * 0.2), -q * 0.1, pz - this.dirXish(k) * s * (w + q * 0.2)); this.mounds.setMatrixAt(mi++, M); } }
    }
    if (!this.airborne) for (let i = 0; i < 13; i++) { // bow wave of dirt around the head
      const a = -2.1 + i * 0.35, ha = Math.atan2(this.dirX, this.dirZ) + a, q = R * (0.27 + (i * 5 % 4) * 0.05) * (1 + 0.15 * Math.sin(time * 14 + i * 2)); const rad = R * (Math.abs(a) < 1 ? 1.5 : 1.25);
      M.makeRotationY(i + time * 2).scale(S.set(q, q * 0.85, q)).setPosition(this.x + Math.sin(ha) * rad, -q * 0.05, this.z + Math.cos(ha) * rad); this.mounds.setMatrixAt(mi++, M);
    }
    this.mounds.count = mi;
    this.body.instanceMatrix.needsUpdate = this.fins.instanceMatrix.needsUpdate = this.mounds.instanceMatrix.needsUpdate = true;
    this.body.count = this.fins.count = Math.max(1, L);
    void this.skin;
  }
  private dirXish(k: number): number { const j = Math.max(0, k - 6), dx = this.path[j] - this.path[k], dz = this.path[j + 2] - this.path[k + 2]; return dx / (Math.hypot(dx, dz) || 1); }
  private dirZish(k: number): number { const j = Math.max(0, k - 6), dx = this.path[j] - this.path[k], dz = this.path[j + 2] - this.path[k + 2]; return dz / (Math.hypot(dx, dz) || 1); }
}
