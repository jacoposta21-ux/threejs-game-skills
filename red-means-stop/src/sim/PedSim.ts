import { Emitter } from '../core/Events';
import { Rng } from '../core/math';
import type { Crosswalk, Network, WalkLink, WalkNode } from './Network';
import type { TrafficSim } from './TrafficSim';

export type PedState = 'walk' | 'wait' | 'cross' | 'fallen' | 'leave';

export class Ped {
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  h = 0;
  ph = 0;
  link: WalkLink | null = null;
  from!: WalkNode;
  t = 0; // distance along link
  state: PedState = 'walk';
  waitT = 0;
  linksLeft = 6;
  speed = 1.3;
  phase = Math.random() * 10;
  fallT = 0;
  scale = 1;
  jaywalker = false;
  fade = 0; // 0..1 spawn/despawn scale
  dodgeT = 0;
  lat = 0; // lateral offset so groups don't overlap
  umbrella = false;
  constructor(public readonly id: number, public shirt: string, public pants: string, public skin: string, public hair: string) {}
}

export type PedEvents = {
  closeCall: { ped: Ped; speed: number };
  hit: { ped: Ped; speed: number; x: number; z: number };
  jaywalk: { ped: Ped };
};

const SHIRTS = ['#d8463b', '#2f7f8f', '#e0b13a', '#efe9dc', '#3f8f5a', '#7fb6d8', '#8a5a9e', '#f07a2a', '#2c3e63', '#c9a0dc'];
const PANTS = ['#2c3e63', '#3a3a40', '#6b5a48', '#4a5560', '#7f9c6b', '#1d1d22'];
const SKIN = ['#f1c9a5', '#d9a77f', '#a86b4c', '#7a4a32', '#f6d7bd', '#c68a62'];
const HAIR = ['#2a1d15', '#5b3a24', '#c9a36a', '#1d1d22', '#8a8a8a', '#a0522d'];

/** Pedestrians walking the sidewalk graph, waiting for walk signals or gaps, crossing at zebras. */
export class PedSim {
  readonly events = new Emitter<PedEvents>();
  peds: Ped[] = [];
  closeCalls = 0;
  hits = 0;
  crossed = 0;
  rain = 0;
  private nextId = 1;
  private rng: Rng;
  private spawnNodes: WalkNode[];
  private spawnWeights: number[];
  private allNodes: WalkNode[];
  private respawnT = 0;
  hurry = 1;

  constructor(private net: Network, private sim: TrafficSim, public target: number, seed: number) {
    this.rng = new Rng(seed);
    this.allNodes = net.walkNodes.filter((n) => n.links.length > 0);
    this.spawnNodes = this.allNodes;
    this.spawnWeights = this.allNodes.map((n) => n.weight * (n.spawn ? 2 : 1));
    // initial population spread over the map so the city is alive at first glance
    for (let i = 0; i < target; i++) this.spawn(true);
  }

  private pickNode(): WalkNode | null {
    if (!this.spawnNodes.length) return null;
    let total = 0;
    for (const w of this.spawnWeights) total += w;
    let r = this.rng.next() * total;
    for (let i = 0; i < this.spawnNodes.length; i++) {
      r -= this.spawnWeights[i];
      if (r <= 0) return this.spawnNodes[i];
    }
    return this.spawnNodes[0];
  }

  spawn(midway = false): Ped | null {
    const node = this.pickNode();
    if (!node) return null;
    const r = this.rng;
    const p = new Ped(this.nextId++, r.pick(SHIRTS), r.pick(PANTS), r.pick(SKIN), r.pick(HAIR));
    p.from = node;
    p.x = p.px = node.x;
    p.z = p.pz = node.z;
    const kid = r.chance(0.12);
    const elder = !kid && r.chance(0.12);
    p.scale = kid ? 0.68 : r.range(0.92, 1.06);
    p.speed = kid ? r.range(1.3, 1.7) : elder ? r.range(0.8, 1.0) : r.range(1.15, 1.55);
    p.jaywalker = !kid && r.chance(0.08);
    p.linksLeft = r.int(4, 12);
    p.lat = r.range(-0.9, 0.9);
    p.umbrella = this.rain > 0.2 && r.chance(0.7);
    p.fade = midway ? 1 : 0;
    this.chooseLink(p);
    if (midway && p.link && p.link.crosswalk === null) {
      p.t = r.range(0, p.link.length * 0.9);
      this.place(p);
      p.px = p.x; p.pz = p.z;
    }
    this.peds.push(p);
    return p;
  }

  private chooseLink(p: Ped) {
    const links = p.from.links;
    if (!links.length) { p.link = null; return; }
    // avoid immediately walking back the way we came when possible
    const options = links.filter((l) => l !== p.link && !(p.link && l.to === this.prevNode(p)));
    const pool = options.length ? options : links;
    // prefer crosswalk links a bit (crossings are the interesting part)
    const weights = pool.map((l) => (l.crosswalk ? 1.6 : 1) * (0.5 + l.to.weight * 0.5));
    let total = 0;
    for (const w of weights) total += w;
    let r = this.rng.next() * total;
    let pick = pool[0];
    for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) { pick = pool[i]; break; } }
    p.link = pick;
    p.t = 0;
    p.state = pick.crosswalk ? 'wait' : 'walk';
    p.waitT = 0;
  }

  private prevNodes = new Map<number, WalkNode>();
  private prevNode(p: Ped) { return this.prevNodes.get(p.id); }

  private place(p: Ped) {
    const l = p.link!;
    const pts = l.pts;
    let acc = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      const L = Math.hypot(bx - ax, bz - az);
      if (acc + L >= p.t || i + 4 >= pts.length) {
        const u = L > 0 ? Math.min(1, Math.max(0, (p.t - acc) / L)) : 0;
        const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
        const lat = l.crosswalk ? p.lat * 0.55 : p.lat;
        p.x = ax + (bx - ax) * u - dz * lat;
        p.z = az + (bz - az) * u + dx * lat;
        p.h = Math.atan2(dx, dz);
        return;
      }
      acc += L;
    }
  }

  /** True if no moving vehicle will reach the crosswalk soon. */
  private gapClear(cw: Crosswalk, needed: number): boolean {
    for (const v of this.sim.vehicles) {
      if (v.state !== 'drive') continue;
      const dx = cw.cx - v.x, dz = cw.cz - v.z;
      const d = Math.hypot(dx, dz);
      if (d > 40) continue;
      if (d < 4.5) return false; // vehicle on or at the crossing
      const fx = Math.sin(v.h), fz = Math.cos(v.h);
      const closing = (dx * fx + dz * fz) / d;
      if (closing < 0.3) continue;
      const tta = d / Math.max(0.5, v.v);
      if (v.v > 1.2 && tta < needed + 1.5) return false;
    }
    return true;
  }

  private vehicleOnCrosswalk(cw: Crosswalk): boolean {
    for (const v of this.sim.vehicles) {
      if (Math.abs(v.x - cw.cx) > 12 || Math.abs(v.z - cw.cz) > 12) continue;
      // distance from vehicle center to the crosswalk segment
      const ax = cw.ax, az = cw.az, bx = cw.bx, bz = cw.bz;
      const ex = bx - ax, ez = bz - az;
      const t = Math.max(0, Math.min(1, ((v.x - ax) * ex + (v.z - az) * ez) / (ex * ex + ez * ez)));
      const d = Math.hypot(v.x - (ax + ex * t), v.z - (az + ez * t));
      if (d < v.length / 2 + 0.8 && t > 0.02 && t < 0.98) return true;
    }
    return false;
  }

  step(dt: number) {
    for (const cw of this.net.crosswalks) {
      cw.pedCount = 0;
      cw.pedPositions.length = 0;
      (cw as Crosswalk & { waiting?: number }).waiting = 0;
    }
    // population control
    this.respawnT -= dt;
    if (this.peds.length < this.target && this.respawnT <= 0) {
      this.respawnT = 0.6;
      this.spawn(false);
    }
    let w = 0;
    for (const p of this.peds) {
      p.px = p.x; p.pz = p.z; p.ph = p.h;
      if (!this.update(p, dt)) continue;
      this.peds[w++] = p;
    }
    this.peds.length = w;
    this.collide(dt);
  }

  private update(p: Ped, dt: number): boolean {
    if (p.state === 'leave') {
      p.fade -= dt * 2;
      return p.fade > 0;
    }
    if (p.fade < 1) p.fade = Math.min(1, p.fade + dt * 2);
    if (p.state === 'fallen') {
      p.fallT -= dt;
      if (p.fallT <= 0) p.state = p.link?.crosswalk ? 'cross' : 'walk';
      if (p.link?.crosswalk) this.registerOnCrosswalk(p, p.link.crosswalk);
      return true;
    }
    const l = p.link;
    if (!l) { p.state = 'leave'; return true; }
    if (p.state === 'wait') {
      const cw = l.crosswalk!;
      (cw as Crosswalk & { waiting?: number }).waiting = ((cw as Crosswalk & { waiting?: number }).waiting ?? 0) + 1;
      p.waitT += dt;
      const ctrl = cw.junction.signal;
      const crossTime = cw.length / p.speed;
      let go = false;
      if (ctrl && cw.signalized) {
        go = ctrl.walkAllowed(cw) && (ctrl.walkTimeLeft() > crossTime * 0.5 || p.waitT < 0.5) && !this.vehicleOnCrosswalk(cw);
        // impatient jaywalkers cross on red when the road looks empty
        if (!go && p.jaywalker && p.waitT > 6 && this.gapClear(cw, crossTime + 2) && !this.vehicleOnCrosswalk(cw)) {
          go = true;
          this.events.emit('jaywalk', { ped: p });
        }
      } else {
        // zebra without signal: cars must yield, but pedestrians still look for a sensible gap
        go = this.gapClear(cw, Math.min(crossTime, 3)) && !this.vehicleOnCrosswalk(cw);
        if (!go && p.waitT > 14 && !this.vehicleOnCrosswalk(cw)) go = true; // assertive after a long wait
      }
      // idle at the curb, facing the road
      p.h = Math.atan2(l.pts[l.pts.length - 2] - l.pts[0], l.pts[l.pts.length - 1] - l.pts[1]);
      if (go) { p.state = 'cross'; this.crossed++; }
      return true;
    }
    const sp = p.speed * (p.state === 'cross' ? 1.25 * this.hurry : 1) * (this.rain > 0.3 ? 1.12 : 1);
    p.t += sp * dt;
    p.phase += dt * sp * 4.2 / p.scale;
    if (p.t >= l.length) {
      this.prevNodes.set(p.id, p.from);
      p.from = l.to;
      p.linksLeft--;
      if (p.linksLeft <= 0 || (p.from.spawn && p.linksLeft < 3)) {
        p.x = p.from.x; p.z = p.from.z;
        p.state = 'leave';
        this.prevNodes.delete(p.id);
        return true;
      }
      this.chooseLink(p);
      if (!p.link) { p.state = 'leave'; return true; }
    }
    this.place(p);
    if (p.state === 'cross' && p.link?.crosswalk) this.registerOnCrosswalk(p, p.link.crosswalk);
    return true;
  }

  private registerOnCrosswalk(p: Ped, cw: Crosswalk) {
    cw.pedCount++;
    cw.pedPositions.push(p.x, p.z);
  }

  /** Close calls and (non-graphic) knock-downs when a vehicle meets a pedestrian. */
  private collide(dt: number) {
    for (const p of this.peds) {
      if (p.state !== 'cross' && p.state !== 'walk') continue;
      if (p.dodgeT > 0) { p.dodgeT -= dt; continue; }
      for (const v of this.sim.vehicles) {
        const dx = p.x - v.x, dz = p.z - v.z;
        if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
        const fx = Math.sin(v.h), fz = Math.cos(v.h);
        const along = dx * fx + dz * fz;
        const side = -dx * fz + dz * fx;
        const hl = v.length / 2, hw = v.width / 2;
        const speed = v.state === 'crashed' ? (this.sim.physics?.wreckSpeed(v) ?? 0) : v.v;
        if (Math.abs(along) < hl + 0.25 && Math.abs(side) < hw + 0.25) {
          if (speed > 1.5) {
            p.state = 'fallen';
            p.fallT = 2.8;
            this.hits++;
            this.events.emit('hit', { ped: p, speed, x: p.x, z: p.z });
          }
          // push out of the vehicle footprint
          const push = hw + 0.35 - Math.abs(side);
          const sgn = side >= 0 ? 1 : -1;
          p.x += -fz * sgn * push * -1 * -1;
          p.z += fx * sgn * push;
          break;
        } else if (speed > 4 && along > 0 && along < hl + 3.5 && Math.abs(side) < hw + 0.6 && p.state === 'cross') {
          p.dodgeT = 1.2;
          this.closeCalls++;
          this.events.emit('closeCall', { ped: p, speed });
          break;
        }
      }
    }
  }

  setTarget(n: number) { this.target = n; }

  reset() {
    this.peds.length = 0;
    this.closeCalls = 0;
    this.hits = 0;
    this.crossed = 0;
    for (const cw of this.net.crosswalks) { cw.pedCount = 0; cw.pedPositions.length = 0; }
  }
}
