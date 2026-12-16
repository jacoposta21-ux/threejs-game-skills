import * as THREE from 'three';
import { GeoBuilder } from '../world/GeoBuilder';
import type { Materials } from '../world/Materials';
import type { Emotion, Pose } from './CharacterModel';

export type AnimalKind = 'lion' | 'dog' | 'pigeon' | 'guinea';

export interface AnimalSpec {
  kind: AnimalKind;
  color: string;
  color2: string;
  color3?: string;
  scale?: number;
}

interface Dims {
  bodyL: number;
  bodyR: number;
  legLen: number;
  headR: number;
  legs: 2 | 4;
}

const DIMS: Record<AnimalKind, Dims> = {
  lion: { bodyL: 1.05, bodyR: 0.36, legLen: 0.42, headR: 0.3, legs: 4 },
  dog: { bodyL: 0.62, bodyR: 0.2, legLen: 0.24, headR: 0.18, legs: 4 },
  pigeon: { bodyL: 0.3, bodyR: 0.14, legLen: 0.1, headR: 0.085, legs: 2 },
  guinea: { bodyL: 0.42, bodyR: 0.16, legLen: 0.04, headR: 0.12, legs: 4 },
};

function blob(): THREE.BufferGeometry {
  return new THREE.CircleGeometry(1, 16);
}

/**
 * Procedural animal rig with the same surface as CharacterModel (root, pose, emotion, kick, update, topWorld...),
 * so animals can be NPCs and possessable hosts without special cases in the game loop.
 */
export class AnimalModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly head = new THREE.Group();
  readonly antenna = new THREE.Group();
  readonly shadow: THREE.Mesh;
  readonly meshes: THREE.Mesh[] = [];
  readonly height: number;
  readonly radius: number;
  readonly headY: number;
  readonly legLen: number;
  readonly headR: number;
  emotion: Emotion = 'neutral';
  pose: Pose = 'none';
  lookYaw = 0;
  lookPitch = 0;
  squash = 1;
  private squashVel = 0;
  private phase = 0;
  private jiggle = 0;
  private blinkTimer = 2;
  private blinkT = 0;
  private curLookYaw = 0;
  private readonly legsG: THREE.Group[] = [];
  private readonly wings: THREE.Group[] = [];
  private readonly tail = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];
  private readonly jaw = new THREE.Group();
  private readonly d: Dims;
  private readonly s: number;

  constructor(
    readonly spec: AnimalSpec,
    mats: Materials,
    seed = 0,
  ) {
    const d = DIMS[spec.kind];
    this.d = d;
    const s = spec.scale ?? 1;
    this.s = s;
    this.phase = seed * 1.3;
    const mat = mats.character;
    const k = spec.kind;
    const c1 = spec.color;
    const c2 = spec.color2;
    const c3 = spec.color3 ?? '#1a1426';
    this.legLen = d.legLen * s;
    this.headR = d.headR * s;
    this.root.add(this.body);
    this.body.position.y = d.legLen * s;

    // ---------- body ----------
    const bb = new GeoBuilder();
    if (k === 'pigeon') {
      bb.sphere(0, d.bodyR, 0, d.bodyR, c1, 12, 9, { sz: 1.5 });
      bb.sphere(0, d.bodyR * 0.75, d.bodyR * 0.55, d.bodyR * 0.82, c2, 10, 8, { sz: 0.9 });
      // Iridescent neck band.
      bb.sphere(0, d.bodyR * 1.45, d.bodyR * 0.95, d.bodyR * 0.55, '#4fb08a', 8, 6);
      // Tail fan.
      bb.add(new THREE.ConeGeometry(d.bodyR * 0.7, d.bodyR * 1.4, 4), c3, { y: d.bodyR * 0.95, z: -d.bodyR * 1.7, rx: -Math.PI / 2 - 0.3, sy: 1, sx: 1.4 });
    } else if (k === 'guinea') {
      bb.sphere(0, d.bodyR, 0, d.bodyR, c1, 12, 9, { sz: 1.45 });
      bb.sphere(0, d.bodyR * 1.15, -d.bodyR * 0.3, d.bodyR * 0.75, c2, 10, 8, { sz: 1.2 });
      bb.sphere(-d.bodyR * 0.4, d.bodyR * 1.3, d.bodyR * 0.2, d.bodyR * 0.45, c3, 8, 6);
    } else {
      const L = d.bodyL;
      const R = d.bodyR;
      bb.sphere(0, R * 0.95, 0, R, c1, 12, 9, { sz: L / (R * 2) });
      bb.sphere(0, R * 0.8, R * 0.2, R * 0.82, c2, 10, 8, { sz: L / (R * 2.4), sy: 0.9 });
      if (k === 'dog') {
        // Spots.
        bb.sphere(R * 0.6, R * 1.25, -L * 0.15, R * 0.42, c3, 8, 6, { sx: 0.5 });
        bb.sphere(-R * 0.55, R * 1.1, L * 0.18, R * 0.35, c3, 8, 6, { sx: 0.5 });
        // Collar.
        bb.add(new THREE.TorusGeometry(R * 0.62, R * 0.12, 5, 12), '#e2473f', { y: R * 1.25, z: L * 0.42, rx: Math.PI / 2 - 0.5 });
        bb.sphere(0, R * 0.85, L * 0.55, R * 0.14, '#f2c14e', 6, 5);
      }
    }
    this.addMesh(this.body, bb, mat);

    // ---------- legs ----------
    const legPos: [number, number][] =
      d.legs === 2
        ? [
            [-0.05, 0.02],
            [0.05, 0.02],
          ]
        : [
            [-d.bodyR * 0.55, d.bodyL * 0.32],
            [d.bodyR * 0.55, d.bodyL * 0.32],
            [-d.bodyR * 0.55, -d.bodyL * 0.32],
            [d.bodyR * 0.55, -d.bodyL * 0.32],
          ];
    for (const [lx, lz] of legPos) {
      const g = new THREE.Group();
      g.position.set(lx * s, d.legLen * s + (k === 'pigeon' ? 0.02 : d.bodyR * 0.4) * s, lz * s);
      const lb = new GeoBuilder();
      const lw = k === 'lion' ? 0.09 : k === 'dog' ? 0.05 : k === 'guinea' ? 0.04 : 0.012;
      const legH = d.legLen + (k === 'pigeon' ? 0.02 : d.bodyR * 0.4);
      lb.cyl(0, -legH, 0, lw * 0.9, lw, legH, k === 'pigeon' ? '#e2647a' : c1, 6);
      if (k === 'pigeon') lb.add(new THREE.ConeGeometry(0.03, 0.06, 3), '#e2647a', { y: -legH + 0.01, z: 0.02, rx: Math.PI / 2 });
      else lb.sphere(0, -legH + lw * 0.6, lw * 0.4, lw * 1.25, k === 'lion' ? c2 : k === 'dog' ? '#fbf7ee' : c2, 6, 5, { sy: 0.6, sz: 1.3 });
      this.addMesh(g, lb, mat);
      g.scale.setScalar(s);
      this.body.parent!.add(g);
      this.legsG.push(g);
    }

    // ---------- wings (pigeon) ----------
    if (k === 'pigeon') {
      for (const side of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(side * d.bodyR * 0.85, d.bodyR * 1.15, 0.02);
        const wb = new GeoBuilder();
        wb.sphere(side * d.bodyR * 0.35, -d.bodyR * 0.1, -d.bodyR * 0.2, d.bodyR * 0.62, c3, 8, 6, { sx: 0.35, sz: 1.6 });
        wb.block(side * d.bodyR * 0.4, -d.bodyR * 0.25, -d.bodyR * 0.7, 0.02, 0.04, 0.12, '#1a1426');
        this.addMesh(w, wb, mat);
        this.body.add(w);
        this.wings.push(w);
      }
    }

    // ---------- tail ----------
    if (k === 'lion' || k === 'dog') {
      this.tail.position.set(0, d.bodyR * 1.25, -d.bodyL * 0.5);
      const tb = new GeoBuilder();
      const tl = k === 'lion' ? 0.55 : 0.28;
      tb.cyl(0, 0, 0, 0.025, 0.035, tl, c1, 5, { rx: -0.9 });
      if (k === 'lion') tb.sphere(0, tl * 0.62, -tl * 0.78, 0.08, '#a0522d', 7, 5);
      this.addMesh(this.tail, tb, mat);
      this.body.add(this.tail);
    }

    // ---------- head ----------
    const headZ = k === 'pigeon' ? d.bodyR * 1.05 : k === 'guinea' ? d.bodyL * 0.42 : d.bodyL * 0.55;
    const headUp = k === 'pigeon' ? d.bodyR * 2.05 : k === 'guinea' ? d.bodyR * 1.0 : d.bodyR * 1.55;
    this.head.position.set(0, headUp, headZ);
    this.body.add(this.head);
    const hb = new GeoBuilder();
    const r = d.headR;
    hb.sphere(0, 0, 0, r, c1, 12, 10);
    if (k === 'lion') {
      // Mane: ring of tufts.
      for (let i = 0; i < 14; i += 1) {
        const a = (i / 14) * Math.PI * 2;
        hb.sphere(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05, -r * 0.25, r * 0.48, i % 2 ? '#a0522d' : '#c06a32', 7, 5, { sz: 0.8 });
      }
      hb.sphere(0, -r * 0.3, r * 0.72, r * 0.48, c2, 9, 7, { sy: 0.75 });
      hb.sphere(0, -r * 0.12, r * 1.12, r * 0.16, '#5a3020', 6, 5, { sy: 0.7 });
      for (const sx of [-1, 1]) hb.sphere(sx * r * 0.62, r * 0.75, 0, r * 0.22, c1, 6, 5, { sz: 0.6 });
    } else if (k === 'dog') {
      hb.sphere(0, -r * 0.25, r * 0.75, r * 0.55, c2, 9, 7, { sz: 1.1, sy: 0.8 });
      hb.sphere(0, -r * 0.05, r * 1.32, r * 0.17, '#1a1426', 6, 5);
      // Floppy ears.
      for (const sx of [-1, 1]) hb.sphere(sx * r * 0.92, -r * 0.15, -r * 0.05, r * 0.42, c3, 7, 5, { sx: 0.35, sy: 1.4 });
    } else if (k === 'pigeon') {
      hb.add(new THREE.ConeGeometry(r * 0.32, r * 0.9, 5), '#f2c14e', { z: r * 1.15, y: -r * 0.1, rx: Math.PI / 2 });
      hb.sphere(0, r * 0.05, r * 0.8, r * 0.22, '#fbf7ee', 5, 4);
    } else {
      hb.sphere(0, -r * 0.3, r * 0.7, r * 0.45, c2, 8, 6, { sy: 0.8 });
      hb.sphere(0, -r * 0.18, r * 1.05, r * 0.12, '#ff8fc0', 5, 4);
      for (const sx of [-1, 1]) hb.sphere(sx * r * 0.7, r * 0.7, -r * 0.1, r * 0.3, '#ffb0c8', 6, 5, { sz: 0.4 });
    }
    this.addMesh(this.head, hb, mat);
    // Jaw for roars / barks.
    const jb = new GeoBuilder();
    if (k === 'lion' || k === 'dog') {
      jb.sphere(0, 0, 0, r * 0.38, c2, 8, 6, { sy: 0.45, sz: 1.2 });
      jb.block(0, r * 0.06, r * 0.1, r * 0.5, r * 0.06, r * 0.3, '#c8243a');
      this.jaw.position.set(0, -r * 0.55, r * 0.6);
      this.addMesh(this.jaw, jb, mat);
      this.head.add(this.jaw);
    }
    // Eyes.
    const eyeR = k === 'pigeon' ? r * 0.28 : k === 'guinea' ? r * 0.26 : r * 0.22;
    const ex = k === 'pigeon' ? r * 0.62 : r * 0.42;
    const ey = k === 'pigeon' ? r * 0.25 : r * 0.28;
    const ez = k === 'pigeon' ? r * 0.55 : r * 0.78;
    for (const sx of [-1, 1]) {
      const eb = new GeoBuilder();
      eb.sphere(0, 0, 0, eyeR, k === 'pigeon' ? '#ff8a3a' : '#fffdf6', 8, 7);
      eb.sphere(0, 0, eyeR * 0.62, eyeR * 0.55, '#1a1426', 8, 6, { sz: 0.5 });
      eb.sphere(eyeR * 0.25, eyeR * 0.25, eyeR * 0.95, eyeR * 0.18, '#ffffff', 4, 3);
      const m = new THREE.Mesh(eb.buildGeometry()!, mat);
      m.position.set(sx * ex, ey, ez);
      if (k === 'pigeon') m.rotation.y = sx * 0.9;
      this.head.add(m);
      this.eyes.push(m);
      this.meshes.push(m);
    }
    this.headY = (d.legLen + headUp) * s;
    this.height = (d.legLen + headUp + r * (k === 'lion' ? 1.5 : 1.1)) * s;
    this.radius = Math.max(0.2, (d.legs === 4 ? d.bodyL * 0.45 : d.bodyR * 1.3) * s);

    // Possession antennae.
    const ab = new GeoBuilder();
    for (const sx of [-1, 1]) {
      ab.cyl(sx * 0.05, 0, 0, 0.012, 0.012, 0.18, '#7bf0b8', 4, { rz: -sx * 0.3 });
      ab.sphere(sx * 0.1, 0.18, 0, 0.04, '#ff6fb5', 6, 5);
    }
    const am = new THREE.Mesh(ab.buildGeometry()!, mats.glow);
    this.antenna.add(am);
    this.antenna.position.y = r * (k === 'lion' ? 1.4 : 1.0);
    this.antenna.visible = false;
    this.head.add(this.antenna);

    this.body.scale.setScalar(s);
    this.shadow = new THREE.Mesh(blob(), mats.shadowBlob);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.02;
    this.shadow.scale.set(this.radius * 1.4, (d.legs === 4 ? d.bodyL * 0.6 : this.radius) * s * 1.2, 1);
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
  }

  private addMesh(parent: THREE.Object3D, b: GeoBuilder, mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(b.buildGeometry()!, mat);
    m.castShadow = true;
    parent.add(m);
    this.meshes.push(m);
    return m;
  }

  setPossessed(on: boolean): void {
    this.antenna.visible = on;
  }

  kick(amount: number): void {
    this.squashVel += amount;
  }

  wobble(amount: number): void {
    this.jiggle = Math.max(this.jiggle, amount);
  }

  update(dt: number, speed01: number, running: boolean, grounded: boolean, vy: number, time: number): void {
    const k = this.spec.kind;
    const moving = speed01 > 0.05 && grounded;
    const freq = (k === 'lion' ? 7 : k === 'dog' ? 12 : k === 'guinea' ? 16 : 14) * (running ? 1.4 : 1);
    if (moving) this.phase += dt * freq * Math.max(0.5, speed01);
    const p = this.phase;
    const amp = moving ? Math.min(1, speed01) : 0;
    // Squash spring.
    this.squashVel += (1 - this.squash) * 180 * dt;
    this.squashVel *= Math.exp(-11 * dt);
    this.squash += this.squashVel * dt * 0.1;
    this.squash = THREE.MathUtils.clamp(this.squash, 0.6, 1.45);
    const sq = this.squash;
    this.root.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    this.jiggle = Math.max(0, this.jiggle - dt * 2);

    // Legs: trot (diagonal pairs) or waddle for birds.
    const swing = (k === 'pigeon' ? 0.7 : 0.65) * amp;
    for (let i = 0; i < this.legsG.length; i += 1) {
      const ph = this.legsG.length === 2 ? i * Math.PI : i === 0 || i === 3 ? 0 : Math.PI;
      this.legsG[i].rotation.x = Math.sin(p + ph) * swing;
    }
    let bob = Math.abs(Math.sin(p)) * 0.05 * amp * this.s;
    let pitch = 0;
    let headNod = 0;
    let jawOpen = 0;
    let wingFlap = 0;
    const t = time;
    switch (this.pose) {
      case 'shocked':
      case 'scared':
        pitch = -0.2;
        jawOpen = 0.6;
        break;
      case 'sit':
      case 'sleep':
        pitch = -0.25;
        bob = -this.legLen * 0.6;
        headNod = this.pose === 'sleep' ? 0.5 : 0;
        break;
      case 'eat':
        headNod = 0.6 + Math.sin(t * 9) * 0.15;
        jawOpen = Math.max(0, Math.sin(t * 9)) * 0.5;
        break;
      case 'proclaim':
      case 'whistle':
      case 'point':
        // Roar / bark / coo.
        pitch = -0.18;
        headNod = -0.35;
        jawOpen = 0.9 + Math.sin(t * 30) * 0.1;
        wingFlap = 1;
        break;
      case 'dance':
      case 'perform':
      case 'cheer':
        bob = Math.abs(Math.sin(t * 8)) * 0.12 * this.s;
        wingFlap = 1;
        break;
      case 'pick':
      case 'cook':
        headNod = 0.7 + Math.sin(t * 14) * 0.2;
        break;
      default:
        break;
    }
    if (!grounded) {
      wingFlap = 1;
      pitch += THREE.MathUtils.clamp(-vy * 0.03, -0.3, 0.3);
    }
    this.body.position.y = this.legLen + bob;
    this.body.rotation.x = pitch;
    this.body.rotation.z = Math.sin(t * 30) * this.jiggle * 0.08;
    // Tail wag (dogs wag when happy).
    const wag = k === 'dog' && (this.emotion === 'happy' || this.emotion === 'love') ? 14 : 3;
    this.tail.rotation.y = Math.sin(t * wag) * (k === 'dog' ? 0.6 : 0.25);
    this.tail.rotation.x = Math.sin(t * 2) * 0.1;
    for (let i = 0; i < this.wings.length; i += 1) {
      const side = i === 0 ? -1 : 1;
      this.wings[i].rotation.z = side * (wingFlap ? 0.4 + Math.sin(t * 34) * 0.9 : 0.05);
    }
    this.jaw.rotation.x = jawOpen * 0.6;
    // Pigeon head bob when walking.
    const kk = 1 - Math.exp(-8 * dt);
    this.curLookYaw += (THREE.MathUtils.clamp(this.lookYaw, -0.9, 0.9) - this.curLookYaw) * kk;
    const peck = k === 'pigeon' && moving ? Math.sin(p * 2) * 0.05 : 0;
    this.head.rotation.set(headNod, this.curLookYaw, this.emotion === 'dazed' ? Math.sin(t * 5) * 0.2 : 0);
    this.head.position.z = (k === 'pigeon' ? this.d.bodyR * 1.05 : this.head.position.z) + peck;
    // Blink.
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkT = 0.12;
      this.blinkTimer = 2 + Math.random() * 3;
    }
    this.blinkT = Math.max(0, this.blinkT - dt);
    const closed = this.pose === 'sleep' ? 0.1 : this.emotion === 'sleepy' ? 0.5 : this.blinkT > 0 ? 0.12 : 1;
    const wide = this.emotion === 'alarmed' || this.emotion === 'scared' ? 1.25 : 1;
    for (const e of this.eyes) e.scale.set(wide, wide * closed, wide);
  }

  topWorld(out: THREE.Vector3): THREE.Vector3 {
    this.head.getWorldPosition(out);
    out.y += this.headR * (this.spec.kind === 'lion' ? 1.6 : 1.3);
    return out;
  }

  handWorld(out: THREE.Vector3): THREE.Vector3 {
    this.head.getWorldPosition(out);
    return out;
  }

  setGhostOpacity(_op: number): void {}

  dispose(): void {
    for (const m of this.meshes) m.geometry.dispose();
  }
}
