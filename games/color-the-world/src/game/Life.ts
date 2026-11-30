// Lightweight environmental life that returns as districts are restored.
// Simple state machines on predefined points/paths; instanced rendering; distance-gated updates.
import * as THREE from 'three';
import type { World } from '../world/World';
import { DISTRICTS, LAKE, type DistrictId } from '../world/layout';
import { mulberry32 } from '../util/math';
import { composeGeometry } from '../paint/Restorables';
import { box, cone, cyl, ico, M, sphere } from '../world/shapes';

interface Agent {
  district: DistrictId;
  threshold: number; // district progress at which this agent appears
  pos: THREE.Vector3;
  target: THREE.Vector3;
  speed: number;
  wait: number;
  phase: number;
  home: THREE.Vector3;
  range: number;
  y: number;
  color: THREE.Color;
  scale: number;
  heading: number;
}

class Herd {
  readonly mesh: THREE.InstancedMesh;
  readonly agents: Agent[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor(geo: THREE.BufferGeometry, capacity: number, readonly kind: 'walker' | 'flyer' | 'swimmer' | 'hopper' | 'flutter', material?: THREE.Material) {
    const mat = material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    this.mesh.count = 0;
    this.mesh.castShadow = kind === 'walker' || kind === 'hopper';
    this.mesh.frustumCulled = false;
  }

  update(dt: number, t: number, progress: Record<DistrictId, number>, world: World, player: THREE.Vector3, rand: () => number, reduced: boolean): number {
    let n = 0;
    for (const a of this.agents) {
      if (progress[a.district] < a.threshold) continue;
      const near = a.pos.distanceToSquared(player) < 200 * 200;
      if (near) this.step(a, dt, t, world, rand);
      if (!near) continue;
      const bob = this.kind === 'walker' && !reduced ? Math.abs(Math.sin(t * 7 + a.phase)) * 0.06 : 0;
      this.p.set(a.pos.x, a.pos.y + bob, a.pos.z);
      let roll = 0;
      if (this.kind === 'flyer') roll = Math.sin(t * 12 + a.phase) * 0.4;
      if (this.kind === 'flutter') roll = Math.sin(t * 25 + a.phase) * 0.9;
      this.e.set(0, a.heading, roll);
      this.q.setFromEuler(this.e);
      this.s.setScalar(a.scale);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, a.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return n;
  }

  private step(a: Agent, dt: number, t: number, world: World, rand: () => number): void {
    switch (this.kind) {
      case 'walker':
      case 'hopper': {
        if (a.wait > 0) {
          a.wait -= dt;
          return;
        }
        const dx = a.target.x - a.pos.x, dz = a.target.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.4) {
          a.wait = 1 + rand() * 4;
          const ang = rand() * Math.PI * 2, r = rand() * a.range;
          a.target.set(a.home.x + Math.cos(ang) * r, 0, a.home.z + Math.sin(ang) * r);
          return;
        }
        const sp = this.kind === 'hopper' ? a.speed * (Math.sin(t * 8 + a.phase) > 0 ? 1.6 : 0.2) : a.speed;
        a.pos.x += (dx / d) * sp * dt;
        a.pos.z += (dz / d) * sp * dt;
        a.heading = Math.atan2(dx, dz);
        a.pos.y = world.groundHeight(a.pos.x, a.pos.z) + (this.kind === 'hopper' ? Math.max(0, Math.sin(t * 8 + a.phase)) * 0.25 : 0);
        break;
      }
      case 'flyer': {
        const ang = t * a.speed + a.phase;
        a.pos.set(a.home.x + Math.cos(ang) * a.range, a.y + Math.sin(t * 0.7 + a.phase) * 3, a.home.z + Math.sin(ang) * a.range * 0.8);
        a.heading = ang + Math.PI;
        break;
      }
      case 'swimmer': {
        const ang = t * a.speed + a.phase;
        a.pos.set(a.home.x + Math.cos(ang) * a.range, a.y, a.home.z + Math.sin(ang * 1.3) * a.range);
        a.heading = ang + Math.PI;
        break;
      }
      case 'flutter': {
        const ang = t * a.speed + a.phase;
        a.pos.set(a.home.x + Math.cos(ang) * a.range + Math.sin(t * 3 + a.phase) * 0.6, a.y + Math.sin(t * 2.3 + a.phase) * 0.5, a.home.z + Math.sin(ang * 0.7) * a.range);
        a.heading = ang;
        break;
      }
    }
  }
}

function colored(parts: { g: THREE.BufferGeometry; m?: THREE.Matrix4; c: string }[]): THREE.BufferGeometry {
  const geo = composeGeometry(parts.map((p) => ({ geometry: p.g, matrix: p.m, color: p.c })));
  // three's vertexColors expects 'color'
  geo.setAttribute('color', geo.getAttribute('aCol'));
  return geo;
}

export class Life {
  readonly group = new THREE.Group();
  private herds: Herd[] = [];
  private rand = mulberry32(555);
  active = 0;
  private halos: THREE.InstancedMesh;
  private haloDistricts: DistrictId[] = [];
  private fountainParticlesT = 0;

  constructor(private readonly world: World) {
    const R = this.rand;
    const person = colored([
      { g: cyl(0.18, 0.24, 0.85, 6), m: M(0, 0.0, 0), c: '#ffffff' },
      { g: cyl(0.22, 0.2, 0.65, 6), m: M(0, 0.8, 0), c: '#ffffff' },
      { g: sphere(0.17, 6, 4), m: M(0, 1.62, 0), c: '#f2c9a0' },
      { g: cone(0.2, 0.18, 6), m: M(0, 1.75, 0), c: '#5a3a24' },
    ]);
    const villagers = new Herd(person, 80, 'walker');
    const shirt = ['#e65f5c', '#5aa9e6', '#7fc97a', '#f2b134', '#b07de8', '#ff7a59', '#3fb7c9', '#f29ccf'];
    const addWalkers = (district: DistrictId, count: number, range: number, speed = 1.3) => {
      const pois = world.ctx.poi[district] ?? [];
      const d = DISTRICTS.find((q) => q.id === district)!;
      for (let i = 0; i < count; i++) {
        const home = pois.length ? pois[i % pois.length].clone() : new THREE.Vector3(d.center.x, 0, d.center.z);
        const pos = home.clone().add(new THREE.Vector3((R() - 0.5) * 4, 0, (R() - 0.5) * 4));
        pos.y = world.groundHeight(pos.x, pos.z);
        villagers.agents.push({ district, threshold: 0.2 + (i / count) * 0.6, pos, target: pos.clone(), speed: speed * (0.7 + R() * 0.6), wait: R() * 3, phase: R() * 10, home: new THREE.Vector3(d.center.x, 0, d.center.z).lerp(home, 0.5), range, y: 0, color: new THREE.Color(shirt[i % shirt.length]), scale: 0.95 + R() * 0.15, heading: 0 });
      }
    };
    addWalkers('village', 22, 26);
    addWalkers('city', 20, 40);
    addWalkers('harbor', 10, 30);
    addWalkers('farm', 6, 25);
    addWalkers('industry', 8, 22);
    addWalkers('forest', 4, 14, 1.0);
    addWalkers('mountain', 4, 30, 1.0);
    this.herds.push(villagers);

    // farm animals
    const cow = colored([
      { g: box(0.9, 0.8, 1.7), m: M(0, 0.55, 0), c: '#ffffff' },
      { g: box(0.5, 0.5, 0.6), m: M(0, 1.0, 1.0), c: '#ffffff' },
      { g: box(0.92, 0.3, 0.5), m: M(0, 0.95, -0.2), c: '#3a3a3a' },
      ...[[-0.3, -0.6], [0.3, -0.6], [-0.3, 0.6], [0.3, 0.6]].map(([x, z]) => ({ g: box(0.18, 0.55, 0.18), m: M(x, 0, z), c: '#3a3a3a' })),
    ]);
    const cows = new Herd(cow, 16, 'walker');
    for (let i = 0; i < 10; i++) {
      const home = new THREE.Vector3(140, 0, -98);
      const pos = home.clone().add(new THREE.Vector3((R() - 0.5) * 10, 0, (R() - 0.5) * 8));
      pos.y = world.groundHeight(pos.x, pos.z);
      cows.agents.push({ district: 'farm', threshold: 0.25 + i * 0.05, pos, target: pos.clone(), speed: 0.5, wait: R() * 5, phase: R() * 10, home, range: 8, y: 0, color: new THREE.Color(i % 3 ? '#ffffff' : '#c8a070'), scale: 1, heading: R() * 6 });
    }
    this.herds.push(cows);
    const sheep = colored([{ g: ico(0.5, 0), m: M(0, 0.6, 0, 0, 1, 0.8, 1.2), c: '#ffffff' }, { g: box(0.25, 0.3, 0.3), m: M(0, 0.6, 0.55), c: '#3a3a3a' }]);
    const sheepHerd = new Herd(sheep, 20, 'walker');
    for (let i = 0; i < 14; i++) {
      const home = new THREE.Vector3(70, 0, -82);
      const pos = home.clone().add(new THREE.Vector3((R() - 0.5) * 8, 0, (R() - 0.5) * 14));
      pos.y = world.groundHeight(pos.x, pos.z);
      sheepHerd.agents.push({ district: 'farm', threshold: 0.3 + i * 0.03, pos, target: pos.clone(), speed: 0.6, wait: R() * 4, phase: R() * 10, home, range: 7, y: 0, color: new THREE.Color('#f8f4ec'), scale: 0.9 + R() * 0.2, heading: R() * 6 });
    }
    this.herds.push(sheepHerd);
    // forest critters: deer + rabbits
    const deer = colored([
      { g: box(0.5, 0.6, 1.3), m: M(0, 0.9, 0), c: '#b07a48' },
      { g: box(0.3, 0.6, 0.3), m: M(0, 1.3, 0.65, 0, 1, 1, 1, 0.4), c: '#b07a48' },
      { g: box(0.25, 0.25, 0.4), m: M(0, 1.75, 0.85), c: '#a06a38' },
      ...[[-0.18, -0.45], [0.18, -0.45], [-0.18, 0.45], [0.18, 0.45]].map(([x, z]) => ({ g: box(0.1, 0.9, 0.1), m: M(x, 0, z), c: '#8a5a32' })),
    ]);
    const deerHerd = new Herd(deer, 10, 'walker');
    for (let i = 0; i < 8; i++) {
      const home = new THREE.Vector3(-110 + (R() - 0.5) * 50, 0, -70 + (R() - 0.5) * 40);
      const pos = home.clone();
      pos.y = world.groundHeight(pos.x, pos.z);
      deerHerd.agents.push({ district: 'forest', threshold: 0.3 + i * 0.06, pos, target: pos.clone(), speed: 1.4, wait: R() * 5, phase: R() * 10, home, range: 14, y: 0, color: new THREE.Color('#ffffff'), scale: 1, heading: 0 });
    }
    this.herds.push(deerHerd);
    const rabbit = colored([{ g: ico(0.18, 0), m: M(0, 0.18, 0, 0, 1, 0.9, 1.3), c: '#c8b8a0' }, { g: box(0.05, 0.22, 0.05), m: M(0.05, 0.3, 0.15), c: '#c8b8a0' }, { g: box(0.05, 0.22, 0.05), m: M(-0.05, 0.3, 0.15), c: '#c8b8a0' }]);
    const rabbits = new Herd(rabbit, 24, 'hopper');
    for (let i = 0; i < 18; i++) {
      const home = new THREE.Vector3(-105 + (R() - 0.5) * 70, 0, -65 + (R() - 0.5) * 60);
      const pos = home.clone();
      pos.y = world.groundHeight(pos.x, pos.z);
      rabbits.agents.push({ district: i % 4 === 0 ? 'mountain' : 'forest', threshold: 0.25 + (i % 6) * 0.08, pos, target: pos.clone(), speed: 2.0, wait: R() * 3, phase: R() * 10, home, range: 6, y: 0, color: new THREE.Color('#ffffff'), scale: 1, heading: 0 });
    }
    this.herds.push(rabbits);
    // chickens near farmhouses
    const chicken = colored([{ g: ico(0.18, 0), m: M(0, 0.25, 0), c: '#ffffff' }, { g: cone(0.05, 0.1, 4), m: M(0, 0.4, 0.15), c: '#e0453c' }]);
    const chickens = new Herd(chicken, 16, 'hopper');
    for (let i = 0; i < 12; i++) {
      const home = new THREE.Vector3(84 + (R() - 0.5) * 8, 0, -92 + (R() - 0.5) * 8);
      const pos = home.clone();
      pos.y = world.groundHeight(pos.x, pos.z);
      chickens.agents.push({ district: 'farm', threshold: 0.25 + i * 0.03, pos, target: pos.clone(), speed: 1.2, wait: R() * 2, phase: R() * 10, home, range: 4, y: 0, color: new THREE.Color('#ffffff'), scale: 1, heading: 0 });
    }
    this.herds.push(chickens);

    // birds / seagulls
    const bird = colored([{ g: box(0.12, 0.1, 0.4), c: '#ffffff' }, { g: box(1.0, 0.03, 0.25), m: M(0, 0.05, 0), c: '#ffffff' }]);
    const birds = new Herd(bird, 90, 'flyer');
    for (const d of DISTRICTS) {
      const n = d.id === 'harbor' ? 16 : d.id === 'forest' ? 16 : 8;
      for (let i = 0; i < n; i++) {
        const col = d.id === 'harbor' ? '#ffffff' : ['#5a3a24', '#3a4a6a', '#e0453c', '#f2b134'][i % 4];
        birds.agents.push({ district: d.id, threshold: 0.25 + (i / n) * 0.6, pos: new THREE.Vector3(), target: new THREE.Vector3(), speed: 0.15 + R() * 0.2, wait: 0, phase: R() * 20, home: new THREE.Vector3(d.center.x + (R() - 0.5) * 40, 0, d.center.z + (R() - 0.5) * 40), range: 12 + R() * 25, y: world.groundHeight(d.center.x, d.center.z) + 16 + R() * 18, color: new THREE.Color(col), scale: d.id === 'harbor' ? 1.3 : 0.8, heading: 0 });
      }
    }
    this.herds.push(birds);
    // fish
    const fishGeo = colored([{ g: cone(0.15, 0.6, 4), m: M(0, 0, 0, 0, 1, 1, 1, Math.PI / 2), c: '#ffffff' }, { g: box(0.02, 0.25, 0.2), m: M(0, -0.12, -0.35), c: '#ffffff' }]);
    const fish = new Herd(fishGeo, 60, 'swimmer');
    for (let i = 0; i < 36; i++) {
      const lake = i < 10;
      const home = lake ? new THREE.Vector3(LAKE.x, 0, LAKE.z) : new THREE.Vector3(100 + (R() - 0.5) * 40, 0, 172 + (R() - 0.5) * 12);
      fish.agents.push({ district: lake ? 'forest' : 'harbor', threshold: 0.25 + (i % 8) * 0.07, pos: new THREE.Vector3(), target: new THREE.Vector3(), speed: 0.3 + R() * 0.4, wait: 0, phase: R() * 20, home, range: lake ? 6 + R() * 6 : 4 + R() * 8, y: lake ? world.terrain.lakeLevel - 0.5 : -0.9, color: new THREE.Color(['#ff7f50', '#ffd166', '#3fb7c9', '#c77dff'][i % 4]), scale: 1, heading: 0 });
    }
    this.herds.push(fish);
    // butterflies
    const bflyGeo = colored([{ g: box(0.3, 0.01, 0.18), c: '#ffffff' }]);
    const bflies = new Herd(bflyGeo, 60, 'flutter', new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (let i = 0; i < 44; i++) {
      const district: DistrictId = i < 14 ? 'village' : i < 30 ? 'forest' : i < 38 ? 'farm' : 'mountain';
      const d = DISTRICTS.find((q) => q.id === district)!;
      const home = new THREE.Vector3(d.center.x + (R() - 0.5) * 50, 0, d.center.z + (R() - 0.5) * 50);
      bflies.agents.push({ district, threshold: 0.2 + (i % 10) * 0.06, pos: new THREE.Vector3(), target: new THREE.Vector3(), speed: 0.3 + R() * 0.3, wait: 0, phase: R() * 20, home, range: 2 + R() * 3, y: world.groundHeight(home.x, home.z) + 1 + R() * 1.2, color: new THREE.Color().setHSL(R(), 0.8, 0.6), scale: 1, heading: 0 });
    }
    this.herds.push(bflies);
    for (const h of this.herds) this.group.add(h.mesh);

    // streetlight halos (night)
    const lamps = world.restorables.items.filter((r) => r.name === 'Streetlight' || r.name === 'Floodlight');
    const haloMat = new THREE.MeshBasicMaterial({ color: '#ffe6a0', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.halos = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 8, 6), haloMat, Math.max(1, lamps.length));
    const m = new THREE.Matrix4();
    lamps.forEach((l, i) => {
      const p = new THREE.Vector3();
      l.kind.mesh.getMatrixAt(l.index, m);
      p.setFromMatrixPosition(m);
      m.makeTranslation(p.x, p.y + 3.45 * (l.name === 'Floodlight' ? 1.2 : 1), p.z);
      this.halos.setMatrixAt(i, m);
      this.haloDistricts.push(l.district);
    });
    this.halos.count = lamps.length;
    this.halos.visible = false;
    this.group.add(this.halos);
    this.lampItems = lamps;
  }

  private lampItems: { progress: number }[] = [];

  update(dt: number, t: number, progress: Record<DistrictId, number>, player: THREE.Vector3, night: number, reduced: boolean, particles: { emit: (p: THREE.Vector3, v: THREE.Vector3, c: string, s: number, l: number, g?: number) => void }): void {
    let n = 0;
    for (const h of this.herds) n += h.update(dt, t, progress, this.world, player, this.rand, reduced);
    this.active = n;
    // lamp halos: only restored lamps in districts ≥25% light up at night
    this.halos.visible = night > 0.3;
    if (this.halos.visible) {
      const m = new THREE.Matrix4();
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < this.halos.count; i++) {
        const lit = this.lampItems[i].progress > 0.9 && progress[this.haloDistricts[i]] >= 0.25;
        if (!lit) {
          this.halos.setMatrixAt(i, zero);
          continue;
        }
        this.halos.getMatrixAt(i, m);
        if (m.elements[0] === 0) {
          // restore from lamp position
          const l = this.lampItems[i] as unknown as { kind: { mesh: THREE.InstancedMesh }; index: number; name: string };
          const p = new THREE.Vector3();
          l.kind.mesh.getMatrixAt(l.index, m);
          p.setFromMatrixPosition(m);
          m.makeTranslation(p.x, p.y + 3.45 * (l.name === 'Floodlight' ? 1.2 : 1), p.z);
          this.halos.setMatrixAt(i, m);
        }
      }
      this.halos.instanceMatrix.needsUpdate = true;
    }
    // fountain
    const fw = this.world.fountainWater;
    fw.visible = progress.village >= 0.25;
    if (fw.visible && fw.position.distanceTo(player) < 60) {
      this.fountainParticlesT += dt;
      while (this.fountainParticlesT > 0.02) {
        this.fountainParticlesT -= 0.02;
        const a = this.rand() * Math.PI * 2;
        const top = fw.position.clone().add(new THREE.Vector3(0, 3.3, 0));
        particles.emit(top, new THREE.Vector3(Math.cos(a) * 1.4, 2.6 + this.rand(), Math.sin(a) * 1.4), '#bfeaf5', 0.07, 1.0, 6);
      }
    }
  }
}
