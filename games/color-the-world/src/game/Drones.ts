// Autonomous painting drones: target registry with reservations, altitude-safe navigation,
// genuine stamping through PaintSystem, battery/paint logistics and charging pads.
import * as THREE from 'three';
import type { World } from '../world/World';
import type { PaintSystem } from './PaintSystem';
import type { Particles } from '../fx/Particles';
import type { Surface } from '../paint/PaintAtlas';
import type { Restorable } from '../paint/Restorables';
import { DISTRICTS, DRONE_PADS, type DistrictId } from '../world/layout';
import { ECONOMY } from '../config/economy';
import { upgradeValue, type GameState } from './State';
import { mulberry32 } from '../util/math';

export type DroneMode = 'charging' | 'ascend' | 'cruise' | 'descend' | 'painting' | 'returning' | 'idle';

export interface Drone {
  id: number;
  mesh: THREE.Group;
  rotors: THREE.Object3D[];
  pos: THREE.Vector3;
  mode: DroneMode;
  battery: number;
  paint: number;
  assign: DistrictId | 'auto';
  targetSurface: Surface | null;
  targetRest: Restorable | null;
  standoff: THREE.Vector3;
  aim: THREE.Vector3;
  aimNormal: THREE.Vector3;
  cruiseY: number;
  pad: THREE.Vector3;
  paintTimer: number;
  stuck: number;
  areaPainted: number;
  accum: number;
}

function droneMesh(): { g: THREE.Group; rotors: THREE.Object3D[] } {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ color: '#59cd90', roughness: 0.4, metalness: 0.3, flatShading: true }));
  body.scale.set(1.2, 0.6, 1.2);
  g.add(body);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.3, 8), new THREE.MeshStandardMaterial({ color: '#ffd166', roughness: 0.3 }));
  tank.position.y = -0.3;
  g.add(tank);
  const rotors: THREE.Object3D[] = [];
  const armMat = new THREE.MeshStandardMaterial({ color: '#2f3e46', roughness: 0.6 });
  const rotMat = new THREE.MeshBasicMaterial({ color: '#dddddd', transparent: true, opacity: 0.55 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.08), armMat);
    arm.position.set(Math.cos(a) * 0.35, 0.05, Math.sin(a) * 0.35);
    arm.rotation.y = -a;
    g.add(arm);
    const rot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.01, 10), rotMat);
    rot.position.set(Math.cos(a) * 0.7, 0.12, Math.sin(a) * 0.7);
    g.add(rot);
    rotors.push(rot);
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: '#59cd90' }));
  light.position.set(0, 0.2, 0.4);
  light.name = 'status';
  g.add(light);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return { g, rotors };
}

export class DroneSystem {
  readonly drones: Drone[] = [];
  readonly group = new THREE.Group();
  private reserved = new Set<number>(); // surface ids
  private reservedRest = new Set<number>();
  focus: THREE.Vector3 | null = null;
  private rand = mulberry32(4242);
  private pads: THREE.Vector3[];
  private tmp = new THREE.Vector3();
  private tmpN = new THREE.Vector3();
  private candidatesByDistrict = new Map<DistrictId, Surface[]>();
  private restByDistrict = new Map<DistrictId, Restorable[]>();

  constructor(private readonly world: World, private readonly paint: PaintSystem, private readonly particles: Particles) {
    this.pads = DRONE_PADS.map((p) => new THREE.Vector3(p.pos.x, world.groundHeight(p.pos.x, p.pos.z) + 0.6, p.pos.z));
    for (const d of DISTRICTS) {
      this.candidatesByDistrict.set(d.id, world.atlas.surfaces.filter((s) => s.district === d.id && s.totalTexels > 20));
      this.restByDistrict.set(d.id, world.restorables.items.filter((r) => r.district === d.id));
    }
  }

  sync(state: GameState): void {
    while (this.drones.length < state.drones.count) this.spawn(state.drones.assign[this.drones.length] ?? 'auto');
    while (state.drones.assign.length < this.drones.length) state.drones.assign.push('auto');
    this.drones.forEach((d, i) => (d.assign = state.drones.assign[i] ?? 'auto'));
  }

  private spawn(assign: DistrictId | 'auto'): void {
    const { g, rotors } = droneMesh();
    const pad = this.pads[this.drones.length % this.pads.length];
    const d: Drone = {
      id: this.drones.length,
      mesh: g,
      rotors,
      pos: pad.clone().add(new THREE.Vector3((this.drones.length % 3) - 1, 0.5, 0)),
      mode: 'idle',
      battery: 1,
      paint: 1,
      assign,
      targetSurface: null,
      targetRest: null,
      standoff: new THREE.Vector3(),
      aim: new THREE.Vector3(),
      aimNormal: new THREE.Vector3(),
      cruiseY: 40,
      pad,
      paintTimer: 0,
      stuck: 0,
      areaPainted: 0,
      accum: 0,
    };
    g.position.copy(d.pos);
    this.group.add(g);
    this.drones.push(d);
  }

  recallAll(): void {
    for (const d of this.drones) this.release(d, 'returning');
  }

  private release(d: Drone, mode: DroneMode): void {
    if (d.targetSurface) this.reserved.delete(d.targetSurface.id);
    if (d.targetRest) this.reservedRest.delete(d.targetRest.id);
    d.targetSurface = null;
    d.targetRest = null;
    d.mode = mode;
    if (mode === 'returning') this.planCruise(d, d.pad);
  }

  /** Pick the best unrestored target in the drone's district, honouring reservations. */
  private selectTarget(d: Drone, autoDistrict: DistrictId): boolean {
    const districtId = d.assign === 'auto' ? autoDistrict : d.assign;
    const list = this.candidatesByDistrict.get(districtId) ?? [];
    const near = this.focus ?? d.pos;
    let best: Surface | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < 48 && list.length; i++) {
      const s = list[Math.floor(this.rand() * list.length)];
      if (s.complete || this.reserved.has(s.id)) continue;
      const remaining = s.totalTexels - s.paintedTexels;
      if (remaining < 10) continue;
      const score = s.center.distanceTo(near) - Math.min(30, Math.sqrt(remaining * s.texelArea)) * 0.8 + (s.weight < 0.5 ? 25 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best && this.world.atlas.findUnpaintedPoint(best, this.rand, this.tmp, this.tmpN)) {
      d.targetSurface = best;
      this.reserved.add(best.id);
      this.setAim(d, best, this.tmp, this.tmpN);
      return true;
    }
    // fall back to small restorables
    const rl = this.restByDistrict.get(districtId) ?? [];
    let bestR: Restorable | null = null;
    let bestRS = Infinity;
    for (let i = 0; i < 32 && rl.length; i++) {
      const r = rl[Math.floor(this.rand() * rl.length)];
      if (r.progress >= 1 || this.reservedRest.has(r.id)) continue;
      const sc = r.center.distanceTo(near);
      if (sc < bestRS) {
        bestRS = sc;
        bestR = r;
      }
    }
    if (bestR) {
      d.targetRest = bestR;
      this.reservedRest.add(bestR.id);
      d.aim.copy(bestR.center);
      d.aimNormal.set(0, 1, 0);
      d.standoff.copy(bestR.center).add(new THREE.Vector3(0, bestR.radius + 2.5, 0));
      this.planCruise(d, d.standoff);
      d.mode = 'ascend';
      return true;
    }
    return false;
  }

  private setAim(d: Drone, s: Surface, p: THREE.Vector3, n: THREE.Vector3): void {
    if (s.charts[0]?.planarY) p.y = this.world.groundHeight(p.x, p.z) + 0.1;
    d.aim.copy(p);
    d.aimNormal.copy(n);
    d.standoff.copy(p).addScaledVector(n, 3.2);
    d.standoff.y = Math.max(d.standoff.y, this.world.groundHeight(d.standoff.x, d.standoff.z) + 1.5);
    this.planCruise(d, d.standoff);
    d.mode = 'ascend';
  }

  private planCruise(d: Drone, to: THREE.Vector3): void {
    let maxH = Math.max(d.pos.y, to.y);
    const steps = Math.ceil(d.pos.distanceTo(to) / 8);
    for (let i = 0; i <= steps; i++) {
      const t = i / Math.max(1, steps);
      maxH = Math.max(maxH, this.world.groundHeight(d.pos.x + (to.x - d.pos.x) * t, d.pos.z + (to.z - d.pos.z) * t));
    }
    // city skyline clearance
    d.cruiseY = Math.max(maxH + 14, to.y + 4, 58 * (this.cityNear(d.pos, to) ? 1 : 0));
  }

  private cityNear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const c = { x: -100, z: 100 };
    return Math.hypot(a.x - c.x, a.z - c.z) < 70 || Math.hypot(b.x - c.x, b.z - c.z) < 70;
  }

  update(dt: number, t: number, state: GameState, playerPos: THREE.Vector3, autoDistrict: DistrictId, creative: boolean): void {
    if (this.drones.length === 0) return;
    const speed = ECONOMY.drone.speed;
    const batteryMax = upgradeValue(state, 'droneBattery');
    const capacity = upgradeValue(state, 'droneCapacity');
    const paintRate = ECONOMY.drone.paintRate * upgradeValue(state, 'droneSpeed');
    const chargeRate = upgradeValue(state, 'droneCharge');
    for (const d of this.drones) {
      const far = d.pos.distanceTo(playerPos) > 140;
      d.accum += dt;
      // far drones tick at 5 Hz with accumulated dt (logic continues, cheaper)
      if (far && d.accum < 0.2) continue;
      const step = d.accum;
      d.accum = 0;
      d.mesh.visible = !far;
      if (d.mode !== 'charging' && d.mode !== 'idle') d.battery -= step / batteryMax;
      const low = d.battery < 0.12 || d.paint < 0.02;
      if (low && d.mode !== 'returning' && d.mode !== 'charging') this.release(d, 'returning');

      switch (d.mode) {
        case 'idle':
        case 'charging': {
          d.battery = Math.min(1, d.battery + (step * chargeRate) / 25);
          d.paint = Math.min(1, d.paint + (step * chargeRate) / 15);
          if (d.battery >= 0.98 && d.paint >= 0.98 && (d.assign !== 'auto' || autoDistrict)) {
            if (!this.selectTarget(d, autoDistrict)) d.mode = 'idle';
          }
          this.moveTowards(d, d.pad.clone().add(new THREE.Vector3(0, 0.6, 0)), speed * 0.5, step);
          break;
        }
        case 'ascend':
          if (this.moveTowards(d, this.tmp.set(d.pos.x, d.cruiseY, d.pos.z), speed, step)) d.mode = 'cruise';
          break;
        case 'cruise':
          if (this.moveTowards(d, this.tmp.set(d.standoff.x, d.cruiseY, d.standoff.z), speed * 1.4, step)) d.mode = 'descend';
          break;
        case 'descend':
          if (this.moveTowards(d, d.standoff, speed * 0.8, step)) {
            d.mode = 'painting';
            d.paintTimer = 0;
          }
          break;
        case 'painting': {
          d.paintTimer += step;
          let done = false;
          if (d.targetSurface) {
            const s = d.targetSurface;
            this.paint.setSource('drone', d.aim);
            const area = this.paint.stamp(d.aim, ECONOMY.drone.radius, paintRate * step, null, s, null);
            if (!creative) d.paint -= (area * 0.35 + step * 0.05) / capacity;
            d.areaPainted += area;
            // hop to next unpainted texel on this surface periodically
            if (d.paintTimer > 0.6) {
              d.paintTimer = 0;
              if (s.complete || !this.world.atlas.findUnpaintedPoint(s, this.rand, this.tmp, this.tmpN)) done = true;
              else {
                if (s.charts[0]?.planarY) this.tmp.y = this.world.groundHeight(this.tmp.x, this.tmp.z) + 0.1;
                d.aim.copy(this.tmp);
                d.aimNormal.copy(this.tmpN);
                d.standoff.copy(this.tmp).addScaledVector(this.tmpN, 3.2);
                d.standoff.y = Math.max(d.standoff.y, this.world.groundHeight(d.standoff.x, d.standoff.z) + 1.5);
              }
            }
            this.moveTowards(d, d.standoff, speed * 0.6, step);
          } else if (d.targetRest) {
            this.paint.setSource('drone', d.aim);
            const area = this.paint.paintRestorable(d.targetRest, 1.2, paintRate * step * 0.6);
            if (!creative) d.paint -= (area * 0.35 + step * 0.05) / capacity;
            d.areaPainted += area;
            if (d.targetRest.progress >= 1) done = true;
          } else done = true;
          if (!far && this.rand() < step * 25) {
            const from = d.pos.clone().add(new THREE.Vector3(0, -0.3, 0));
            const v = d.aim.clone().sub(from).normalize().multiplyScalar(8);
            this.particles.emit(from, v, '#59cd90', 0.05, 0.4, 0);
          }
          if (done) {
            this.release(d, 'idle');
            if (!(d.battery < 0.2 || d.paint < 0.1) && !this.selectTarget(d, autoDistrict)) this.release(d, 'returning');
            else if (d.battery < 0.2 || d.paint < 0.1) this.release(d, 'returning');
          }
          break;
        }
        case 'returning': {
          const above = this.tmp.set(d.pad.x, d.cruiseY, d.pad.z);
          if (Math.hypot(d.pos.x - d.pad.x, d.pos.z - d.pad.z) > 1.5) {
            if (d.pos.y < d.cruiseY - 0.5 && Math.hypot(d.pos.x - d.pad.x, d.pos.z - d.pad.z) > 6) this.moveTowards(d, this.tmp.set(d.pos.x, d.cruiseY, d.pos.z), speed, step);
            else this.moveTowards(d, above, speed * 1.4, step);
          } else if (this.moveTowards(d, d.pad.clone().add(new THREE.Vector3(0, 0.6, 0)), speed * 0.6, step)) d.mode = 'charging';
          break;
        }
      }
      d.battery = Math.max(0, d.battery);
      d.paint = Math.max(0, d.paint);
      if (!far) {
        d.mesh.position.copy(d.pos);
        d.mesh.position.y += Math.sin(t * 3 + d.id) * 0.08;
        for (const r of d.rotors) r.rotation.y += step * 40;
        const st = d.mesh.getObjectByName('status') as THREE.Mesh;
        (st.material as THREE.MeshBasicMaterial).color.set(d.mode === 'painting' ? '#ffd166' : d.mode === 'charging' ? '#5aa9e6' : d.mode === 'returning' ? '#e46d4f' : '#59cd90');
        if (d.mode === 'painting') d.mesh.lookAt(d.aim.x, d.mesh.position.y, d.aim.z);
      }
    }
  }

  private moveTowards(d: Drone, target: THREE.Vector3, speed: number, dt: number): boolean {
    const delta = this.tmpN.copy(target).sub(d.pos);
    const dist = delta.length();
    if (dist < 0.3) {
      d.pos.copy(target);
      return true;
    }
    const stepLen = Math.min(dist, speed * dt);
    d.pos.addScaledVector(delta.divideScalar(dist), stepLen);
    // never clip into terrain
    const g = this.world.groundHeight(d.pos.x, d.pos.z) + 0.8;
    if (d.pos.y < g) d.pos.y = g;
    if (d.mode === 'cruise' || d.mode === 'returning') d.mesh.rotation.y = Math.atan2(delta.x, delta.z);
    return false;
  }

  statusLabel(d: Drone): string {
    const m: Record<DroneMode, string> = { charging: 'Charging', ascend: 'Taking off', cruise: 'Flying', descend: 'Approaching', painting: 'Painting', returning: 'Returning', idle: 'Idle' };
    return m[d.mode];
  }
}
