import { Emitter } from '../core/Events';
import { tk } from '../i18n';
import { Rng, clamp, obbOverlap } from '../core/math';
import type { Edge, Junction, Network } from './Network';
import { findRoute, routeIdealTime } from './Pathfinder';
import { PERSONALITIES, STATUS_QUIPS, type PersonalityId } from './Personalities';
import type { SignalHead } from './Signals';
import { Vehicle } from './Vehicle';
import { VEHICLE_SPECS, type VehicleKind } from './VehicleTypes';

export interface SimConfig {
  spawnRate: number; // vehicles per minute (before multipliers)
  mix: Partial<Record<VehicleKind, number>>;
  personalities: Partial<Record<PersonalityId, number>>;
  ruleBreak: number; // 0..1 scales risky behaviour
  chaos: boolean;
  speedFactor: number;
  maxVehicles: number;
  clearTime: number; // seconds before an incident is cleared by a tow
  rain: number; // 0..1
  cameras: boolean; // traffic cameras reduce red-light running
  rightOnRed: boolean;
  emergencyPriority: boolean;
  physicsIntensity: number;
  emergencyRate: number; // emergency vehicles per minute
  towTrucks: boolean;
}

export const DEFAULT_SIM_CONFIG: SimConfig = {
  spawnRate: 14,
  mix: { sedan: 4, compact: 3, suv: 2, van: 1, pickup: 1, sports: 0.5 },
  personalities: { calm: 4, professional: 2, distracted: 1, impatient: 1, aggressive: 1, inexperienced: 1 },
  ruleBreak: 0.5,
  chaos: false,
  speedFactor: 1,
  maxVehicles: 120,
  clearTime: 16,
  rain: 0,
  cameras: false,
  rightOnRed: false,
  emergencyPriority: false,
  physicsIntensity: 1,
  emergencyRate: 0,
  towTrucks: true,
};

export interface CrashPhysics {
  addWreck(v: Vehicle, vx: number, vz: number, spin: number, lift: number): void;
  removeWreck(v: Vehicle): void;
  impulse(v: Vehicle, ix: number, iz: number, spin: number): void;
  step(dt: number): void;
  wreckSpeed(v: Vehicle): number;
}

export interface Incident {
  id: number;
  x: number;
  z: number;
  wrecks: Vehicle[];
  created: number;
  clearAt: number;
  tow: Vehicle | null;
  towDispatched: boolean;
  cleared: boolean;
  lane: Edge | null;
}

export type SimEvents = {
  spawn: { v: Vehicle };
  delivered: { v: Vehicle; travel: number; wait: number; ideal: number };
  crash: { x: number; z: number; impact: number; a: Vehicle; b: Vehicle | null; secondary: boolean; incident: Incident };
  honk: { v: Vehicle };
  skid: { v: Vehicle };
  redRun: { v: Vehicle };
  gaveUp: { v: Vehicle };
  emergencyArrived: { v: Vehicle; late: boolean; delay: number };
  incidentCleared: { incident: Incident };
  towArrived: { incident: Incident };
  laneChange: { v: Vehicle };
  breakdown: { v: Vehicle };
};

const DT_PERCEIVE_MIN = 0.12;
const tmp = { x: 0, z: 0, h: 0 };
const tmpF = { x: 0, z: 0, h: 0 };
const tmpR = { x: 0, z: 0, h: 0 };

class SpatialHash {
  private cells = new Map<number, Vehicle[]>();
  private pool: Vehicle[][] = [];
  constructor(private size = 7) {}
  key(ix: number, iz: number) { return (ix + 4096) * 8192 + (iz + 4096); }
  clear() {
    for (const arr of this.cells.values()) { arr.length = 0; this.pool.push(arr); }
    this.cells.clear();
  }
  insert(v: Vehicle) {
    const k = this.key(Math.floor(v.x / this.size), Math.floor(v.z / this.size));
    let arr = this.cells.get(k);
    if (!arr) { arr = this.pool.pop() ?? []; this.cells.set(k, arr); }
    arr.push(v);
  }
  query(x: number, z: number, r: number, out: Vehicle[]): Vehicle[] {
    out.length = 0;
    const x0 = Math.floor((x - r) / this.size), x1 = Math.floor((x + r) / this.size);
    const z0 = Math.floor((z - r) / this.size), z1 = Math.floor((z + r) / this.size);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const arr = this.cells.get(this.key(ix, iz));
      if (arr) for (const v of arr) out.push(v);
    }
    return out;
  }
}

/**
 * Kinematic traffic simulation on the lane graph. Normal traffic uses the Intelligent Driver
 * Model with personality-driven parameters and a perception delay; only vehicles involved in a
 * collision are handed to the rigid-body CrashPhysics.
 */
export class TrafficSim {
  readonly events = new Emitter<SimEvents>();
  vehicles: Vehicle[] = [];
  incidents: Incident[] = [];
  time = 0;
  cfg: SimConfig;
  rng = new Rng(7);
  physics: CrashPhysics | null = null;
  spawnMultiplier = 1;
  spawnBias: Junction | null = null; // event surge source
  spawnBiasStrength = 0;
  spawning = true;
  // stats
  delivered = 0;
  accidents = 0;
  gaveUp = 0;
  redRuns = 0;
  backlog = 0;
  private spawnAcc = 0;
  private emergencyAcc = 0;
  private hash = new SpatialHash(7);
  private qbuf: Vehicle[] = [];
  private incidentId = 0;
  private blockerTimer = 0;
  private headStatTimer = 0;
  private pendingSpawns = new Map<Edge, number>();
  private edgeSamples: { e: Edge; s: number; x: number; z: number }[] = [];
  private sampleGrid = new Map<number, number[]>();
  private exitWeights: number[] = [];

  constructor(public readonly net: Network, cfg: Partial<SimConfig> = {}) {
    this.cfg = { ...DEFAULT_SIM_CONFIG, ...cfg };
    for (const e of net.edges) {
      const turn = e.headingChange;
      if (turn > 0.15) {
        const radius = e.length / turn;
        e.curveSpeed = clamp(Math.sqrt(3.4 * radius), 3.6, e.speed);
      } else e.curveSpeed = e.speed;
      if (e.kind === 'conn' && e.turn === 'left' && e.rank === 1) {
        let m = Infinity;
        for (const c of e.conflicts) if (c.other.rank > e.rank && !c.merge) m = Math.min(m, c.sSelf);
        if (m < Infinity && m > 5) e.holdS = m - 3.6;
      }
      // sample points for blocker projection
      for (let s = 0; s <= e.length; s += 1.5) {
        e.sample(s, tmp);
        const idx = this.edgeSamples.length;
        this.edgeSamples.push({ e, s, x: tmp.x, z: tmp.z });
        const k = this.gridKey(tmp.x, tmp.z);
        let arr = this.sampleGrid.get(k);
        if (!arr) this.sampleGrid.set(k, (arr = []));
        arr.push(idx);
      }
    }
    this.exitWeights = net.exits.map((j) => j.def.spawnWeight ?? 1);
  }

  private gridKey(x: number, z: number) { return (Math.floor(x / 6) + 4096) * 8192 + Math.floor(z / 6) + 4096; }

  setSeed(seed: number) { this.rng.seed(seed); }

  get activeCount() { return this.vehicles.length; }

  // ---------------------------------------------------------------- spawning
  spawnVehicle(opts: {
    entry?: Edge; kind?: VehicleKind; pers?: PersonalityId; dest?: Junction; placeS?: number; speed?: number; force?: boolean;
  } = {}): Vehicle | null {
    const net = this.net;
    if (!net.entries.length) return null;
    const entry = opts.entry ?? this.pickEntry();
    const kind = opts.kind ?? this.rng.weighted(this.cfg.mix);
    const spec = VEHICLE_SPECS[kind];
    let persId = opts.pers ?? this.rng.weighted(this.cfg.personalities);
    if (spec.emergency || kind === 'tow') persId = 'professional';
    if (kind === 'schoolbus' && !opts.pers) persId = 'calm';
    const pers = PERSONALITIES[persId];
    const v = new Vehicle(spec, pers, this.rng.pick(spec.paints));
    const s0 = opts.placeS ?? v.length / 2 + 0.2;
    if (!opts.force && !this.laneClear(entry, s0, v.length)) return null;
    // destination
    let route: Edge[] | null = null;
    let dest: Junction | null = opts.dest ?? null;
    for (let attempt = 0; attempt < 6 && !route; attempt++) {
      if (!dest || attempt > 0) dest = this.pickExit(entry.from!);
      if (!dest) break;
      route = findRoute(net, entry, dest, { congestion: pers.congestionAware });
      if (opts.dest && !route) break;
    }
    if (!route || !dest) return null;
    v.route = route;
    v.ri = 0;
    v.edge = entry;
    v.s = s0;
    v.dest = dest;
    v.origin = entry.from!;
    v.spawnTime = this.time;
    v.ideal = routeIdealTime(route);
    v.v = opts.speed ?? Math.min(entry.speed * 0.6, spec.maxSpeed * 0.6);
    v.siren = v.emergency;
    v.honkT = this.rng.range(3, 8);
    v.perceiveT = this.rng.range(0, pers.reaction);
    v.quip = this.rng.pick(STATUS_QUIPS[pers.id]);
    v.patience = 1;
    this.insertSorted(entry, v);
    this.placeVehicle(v);
    v.px = v.x; v.pz = v.z; v.ph = v.h;
    v.lastProgressT = this.time;
    this.vehicles.push(v);
    this.events.emit('spawn', { v });
    return v;
  }

  private laneClear(lane: Edge, s0: number, len: number): boolean {
    for (const o of lane.vehicles) {
      if (Math.abs(o.s - s0) < (o.length + len) / 2 + 2.5) return false;
    }
    for (const b of lane.blockers) if (Math.abs(b.s - s0) < len / 2 + 3) return false;
    return true;
  }

  private pickEntry(): Edge {
    const entries = this.net.entries;
    let total = 0;
    const w = entries.map((e) => {
      let x = e.from!.def.spawnWeight ?? 1;
      if (this.spawnBias && e.from === this.spawnBias) x *= 1 + this.spawnBiasStrength;
      total += x;
      return x;
    });
    let r = this.rng.next() * total;
    for (let i = 0; i < entries.length; i++) { r -= w[i]; if (r <= 0) return entries[i]; }
    return entries[entries.length - 1];
  }

  private pickExit(origin: Junction): Junction | null {
    const exits = this.net.exits;
    let total = 0;
    for (let i = 0; i < exits.length; i++) if (exits[i] !== origin) total += this.exitWeights[i];
    let r = this.rng.next() * total;
    for (let i = 0; i < exits.length; i++) {
      if (exits[i] === origin) continue;
      r -= this.exitWeights[i];
      if (r <= 0) return exits[i];
    }
    return exits.find((e) => e !== origin) ?? null;
  }

  private insertSorted(e: Edge, v: Vehicle) {
    const list = e.vehicles;
    let i = 0;
    while (i < list.length && list[i].s < v.s) i++;
    list.splice(i, 0, v);
  }

  private removeFromEdge(e: Edge, v: Vehicle) {
    const i = e.vehicles.indexOf(v);
    if (i >= 0) e.vehicles.splice(i, 1);
  }

  // ---------------------------------------------------------------- main step
  step(dt: number): void {
    this.time += dt;
    // Spawning
    if (this.spawning) {
      const rate = this.cfg.spawnRate * this.spawnMultiplier;
      this.spawnAcc += (rate / 60) * dt;
      while (this.spawnAcc >= 1) {
        this.spawnAcc -= 1;
        if (this.vehicles.length >= this.cfg.maxVehicles) { this.backlog++; continue; }
        const entry = this.pickEntry();
        this.pendingSpawns.set(entry, (this.pendingSpawns.get(entry) ?? 0) + 1);
      }
      if (this.cfg.emergencyRate > 0) {
        this.emergencyAcc += (this.cfg.emergencyRate / 60) * dt;
        if (this.emergencyAcc >= 1) {
          this.emergencyAcc -= 1;
          this.spawnVehicle({ kind: this.rng.pick(['ambulance', 'police', 'firetruck'] as VehicleKind[]) });
        }
      }
      for (const [entry, n] of this.pendingSpawns) {
        if (n <= 0) continue;
        if (this.spawnVehicle({ entry })) this.pendingSpawns.set(entry, n - 1);
      }
      this.backlog = 0;
      for (const n of this.pendingSpawns.values()) this.backlog += n;
    }

    // Snapshot previous transforms for render interpolation.
    for (const v of this.vehicles) {
      v.px = v.x; v.pz = v.z; v.ph = v.h; v.py = v.y;
      v.pq[0] = v.qx; v.pq[1] = v.qy; v.pq[2] = v.qz; v.pq[3] = v.qw;
    }

    this.hash.clear();
    for (const v of this.vehicles) if (v.state !== 'done') this.hash.insert(v);

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.state === 'drive') this.updateVehicle(v, dt);
    }
    // Keep edge lists sorted (overtakes by emergency vehicles, lane-change mapping).
    for (const e of this.net.edges) {
      const l = e.vehicles;
      for (let i = 1; i < l.length; i++) {
        const x = l[i];
        let k = i - 1;
        while (k >= 0 && l[k].s > x.s) { l[k + 1] = l[k]; k--; }
        l[k + 1] = x;
      }
    }

    if (this.physics) this.physics.step(dt);
    this.detectCollisions();
    this.updateIncidents(dt);

    this.blockerTimer -= dt;
    if (this.blockerTimer <= 0) { this.blockerTimer = 0.4; this.refreshBlockers(); }
    this.headStatTimer -= dt;
    if (this.headStatTimer <= 0) { this.headStatTimer = 0.25; this.updateHeadStats(); }

    // Remove finished vehicles.
    let w = 0;
    for (const v of this.vehicles) {
      if (v.state === 'done') {
        if (v.fade > 0 && v.state === 'done') {
          // handled by renderer fade; we drop immediately from sim
        }
        continue;
      }
      this.vehicles[w++] = v;
    }
    this.vehicles.length = w;
  }

  // ---------------------------------------------------------------- per-vehicle behaviour
  private desiredSpeed(v: Vehicle, e: Edge): number {
    const spec = v.spec, p = v.pers;
    let lim = e.kind === 'lane' ? e.speed * p.speedFactor : e.speed;
    if (e.curveSpeed < lim) lim = e.curveSpeed * p.turnFactor * (spec.turnSlow / 0.7);
    let v0 = Math.min(spec.maxSpeed * (v.emergency ? 1 : p.speedFactor), lim);
    v0 *= this.cfg.speedFactor * (1 - this.cfg.rain * 0.18);
    if (v.emergency && v.siren) v0 = Math.min(spec.maxSpeed, v0 * 1.25);
    return Math.max(0.5, v0);
  }

  private updateVehicle(v: Vehicle, dt: number): void {
    const p = v.pers;
    v.perceiveT -= dt;
    if (v.zoneOut > 0) v.zoneOut -= dt;
    else if (p.id === 'distracted' && this.rng.chance(dt * 0.025 * (0.5 + this.cfg.ruleBreak))) v.zoneOut = this.rng.range(1.2, 2.6);
    if (v.yieldEmerg > 0) v.yieldEmerg -= dt;
    if (v.quipT > 0) v.quipT -= dt;
    if (v.perceiveT <= 0) {
      v.perceiveT = Math.max(DT_PERCEIVE_MIN, p.reaction * this.rng.range(0.75, 1.25) * (v.zoneOut > 0 ? 2.5 : 1));
      this.perceive(v);
    }

    // Tow trucks handle their incident.
    if (v.tow && v.tow.phase === 'hook') {
      v.v = 0;
      v.acc = 0;
      v.tow.timer -= dt;
      if (v.tow.timer <= 0) {
        const inc = this.incidents.find((i) => i.id === v.tow!.incident);
        if (inc) this.clearIncident(inc);
        v.tow.phase = 'leave';
      }
      this.placeVehicle(v);
      return;
    }
    if (v.broken > 0) {
      v.broken -= dt;
      v.acc = -v.spec.decel;
      v.v = Math.max(0, v.v - v.spec.decel * dt);
      v.status = tk('Broken down. Hazard lights on.');
      if (v.broken <= 0) { v.status = tk('Back on the road.'); }
      this.advance(v, dt);
      return;
    }

    const e = v.edge;
    let v0 = this.desiredSpeed(v, e);
    if (v.yieldEmerg > 0) { v0 = Math.min(v0, 2.5); v.pull = Math.min(1.4, v.pull + dt * 2); }
    else if (v.pull > 0) v.pull = Math.max(0, v.pull - dt * 1.2);

    // Scan ahead along the route for leaders, stop lines, blockers and speed changes.
    let gap = Infinity, lv = 0;
    let dist = -v.s;
    const look = Math.max(45, (v.v * v.v) / (2 * v.spec.decel) + 25);
    v.waitingAtLine = false;
    v.obstacle = '';
    let firstJunction = true;
    for (let i = v.ri; i < v.route.length && dist < look; i++) {
      const edge = v.route[i];
      const next = v.route[i + 1];
      const laneChangeNext = next && next.kind === 'lane' && edge.kind === 'lane';
      // vehicles
      const list = edge.vehicles;
      for (let k = 0; k < list.length; k++) {
        const o = list[k] as Vehicle;
        if (o === v) continue;
        if (i === v.ri && o.s <= v.s) continue;
        if (v.emergency && o.yieldEmerg > 0 && o.v < 4) continue; // pass pulled-over cars
        const g = dist + o.s - o.length / 2 - v.length / 2;
        if (g < gap) { gap = g; lv = o.v; v.obstacle = 'veh'; v.obstacleRef = o.id; }
        break;
      }
      for (const b of edge.blockers) {
        if (i === v.ri && b.s < v.s - 1) continue;
        if (v.tow && b.id === v.tow.incident) {
          const g = dist + b.s - v.length / 2 - 7;
          if (g < gap) { gap = Math.max(0, g); lv = 0; }
          if (g < 2 && v.v < 1 && v.tow.phase === 'go') { v.tow.phase = 'hook'; v.tow.timer = 2.5; const inc = this.incidents.find((x) => x.id === v.tow!.incident); if (inc) this.events.emit('towArrived', { incident: inc }); }
          continue;
        }
        const g = dist + b.s - 1.4 - v.length / 2;
        if (g < gap) { gap = g; lv = 0; v.obstacle = 'blocker'; v.obstacleRef = b.id; }
      }
      // pedestrians on crosswalks this edge crosses
      for (const c of edge.crossings) {
        if (!c.cw.pedCount) continue;
        if (i === v.ri && c.s < v.s - v.length / 2) continue;
        edge.sample(c.s, tmp);
        const pp = c.cw.pedPositions;
        let blocked = false;
        for (let k = 0; k < pp.length; k += 2) {
          if (Math.hypot(pp[k] - tmp.x, pp[k + 1] - tmp.z) < 3.4) { blocked = true; break; }
        }
        if (blocked) {
          const g = dist + c.s - 2.0 - v.length / 2;
          if (g > -1 && g < gap) { gap = Math.max(0.01, g); lv = 0; v.obstacle = 'ped'; v.obstacleRef = 0; }
        }
      }
      // Permissive left turn: wait inside the box before the conflict point.
      if (edge.kind === 'conn' && edge.holdS > 0 && i === v.ri && v.boxHold && v.s < edge.holdS + 0.5) {
        const g = edge.holdS - v.s - v.length / 2 + 0.6;
        if (g < gap) { gap = Math.max(0.02, g); lv = 0; v.obstacle = 'hold'; v.obstacleRef = 0; }
      }
      // Vehicles on other connections merging into the same lane: whoever is closer to the merge leads.
      if (edge.kind === 'conn') {
        const myD = dist + edge.length;
        for (const c of edge.conflicts) {
          if (!c.merge) continue;
          for (const ov of c.other.vehicles as Vehicle[]) {
            if (ov.boxHold && ov.v < 0.5) continue; // holding for oncoming traffic, not merging yet
            const ovD = c.other.length - ov.s;
            if (ovD > myD - 0.3 && !(Math.abs(ovD - myD) < 0.3 && ov.id > v.id)) continue;
            const g = myD - ovD - ov.length / 2 - v.length / 2;
            if (g < gap) { gap = Math.max(0.05, g); lv = ov.v; v.obstacle = 'merge'; v.obstacleRef = ov.id; }
          }
        }
      }
      // speed constraint of this edge
      if (i > v.ri) {
        const lim = this.desiredSpeed(v, edge);
        const allowed = Math.sqrt(lim * lim + 2 * v.spec.decel * 0.8 * Math.max(0, dist));
        if (allowed < v0) v0 = allowed;
      }
      if (laneChangeNext) {
        // Must change lanes before the end of this one.
        if (i === v.ri) {
          const g = dist + edge.length - 4 - v.length / 2;
          if (g < gap) { gap = g; lv = 0; v.obstacle = 'lanechange'; v.obstacleRef = 0; }
        }
        dist += edge.length;
        i++; // skip the sibling, continue scanning from what follows it
        continue;
      }
      if (edge.kind === 'lane' && next && next.kind === 'conn') {
        if (!firstJunction) { dist += edge.length; continue; }
        firstJunction = false;
        // Junction entry decision for the first junction ahead.
        if (v.decisionFor !== next) {
          v.decisionFor = next;
          v.committed = false;
          v.runRed = false;
          v.hesitate = p.hesitation * (next.turn === 'straight' ? 0.4 : 1);
          this.decide(v, edge, next, dist + edge.length);
        }
        for (const sib of edge.out) {
          if (sib === next) continue;
          for (const o of sib.vehicles) {
            if (o.s - o.length / 2 > 3) continue;
            const g = dist + edge.length + o.s - o.length / 2 - v.length / 2;
            if (g < gap) { gap = g; lv = o.v; v.obstacle = 'diverge'; v.obstacleRef = o.id; }
          }
        }
        if (!v.go) {
          const g = dist + edge.length - 0.6 - v.length / 2;
          if (g < gap) { gap = g; lv = 0; v.obstacle = 'line'; v.obstacleRef = 0; }
          if (g < 8) v.waitingAtLine = true;
        }
        dist += edge.length;
        // Do not look past an unresolved junction for vehicles (they are not our concern yet).
        if (!v.go) break;
        continue;
      }
      dist += edge.length;
    }

    // Perceived cross-traffic obstacle (from the probe).
    if (v.probeAt < Infinity) {
      const g = v.probeAt - v.odo - v.length / 2;
      if (g < gap) { gap = g; lv = 0; v.obstacle = 'probe'; v.obstacleRef = 0; }
    }

    // IDM
    const a = v.spec.accel * p.accelFactor * (v.emergency ? 1.2 : 1);
    const b = v.spec.decel * (1 - this.cfg.rain * 0.25);
    const T = p.headway * (1 + this.cfg.rain * 0.3);
    let acc = a * (1 - Math.pow(v.v / v0, 4));
    if (gap < Infinity) {
      const sStar = p.minGap + Math.max(0, v.v * T + (v.v * (v.v - lv)) / (2 * Math.sqrt(a * b)));
      const gg = Math.max(gap, 0.05);
      acc -= a * (sStar / gg) * (sStar / gg);
    }
    const maxDec = v.spec.maxDecel * (1 - this.cfg.rain * 0.3);
    if (acc < -maxDec) acc = -maxDec;
    if (gap < 0.3 && v.v < 0.5) acc = Math.min(acc, 0);

    // Start-up reaction delay for queues.
    if (v.v < 0.25 && acc > 0.2) {
      if (!v.starting) { v.starting = true; v.startDelay = p.reaction * 0.5 + this.rng.range(0, 0.25) + (v.zoneOut > 0 ? 1.2 : 0); }
      if (v.startDelay > 0) { v.startDelay -= dt; acc = 0; }
    } else if (v.v > 1) v.starting = false;

    if (acc < -v.spec.decel * 1.7 && v.v > 7) {
      if (!v.braking || acc < -6.5) this.events.emit('skid', { v });
    }
    v.braking = acc < -0.6 || (v.v < 0.3 && gap < 6);
    v.acc = acc;
    v.v = Math.max(0, v.v + acc * dt);
    this.advance(v, dt);

    // Waiting and patience
    if (v.v < 1.0) {
      v.stopT += dt;
      v.wait += dt;
      const rate = v.waitingAtLine || gap < 12 ? 1 : 0.4;
      v.patience = Math.max(0, v.patience - (dt * rate) / p.patience);
    } else {
      v.stopT = 0;
      v.patience = Math.min(1, v.patience + dt * 0.015);
    }
    if (v.patience < 0.45 && v.stopT > 2.5 && !v.emergency) {
      v.honkT -= dt;
      if (v.honkT <= 0) {
        v.honkT = (60 / Math.max(0.1, p.honkRate)) * this.rng.range(0.6, 1.4) * (v.patience < 0.15 ? 0.6 : 1);
        this.events.emit('honk', { v });
      }
    }
    // Stuck failsafe: never let the city lock up permanently.
    if (v.odo - v.lastProgressOdo > 3) { v.lastProgressOdo = v.odo; v.lastProgressT = this.time; }
    const stuckFor = this.time - v.lastProgressT;
    if (stuckFor > 35 && v.stuckReroutes < 2 && v.edge.kind === 'lane' && !(v.nextConn?.head && v.pState === 'red')) {
      v.stuckReroutes++;
      v.lastProgressT = this.time - 10;
      this.reroute(v, true);
    }
    if (stuckFor > 80 && !v.emergency) {
      this.gaveUp++;
      v.status = tk('Gave up and took the bus.');
      this.events.emit('gaveUp', { v });
      this.removeVehicle(v);
    }
    this.updateStatus(v, gap);
  }

  private advance(v: Vehicle, dt: number): void {
    const ds = v.v * dt;
    v.s += ds;
    v.odo += ds;
    while (v.s > v.edge.length) {
      const next = v.route[v.ri + 1];
      if (!next) {
        this.deliver(v);
        return;
      }
      if (next.kind === 'lane' && v.edge.kind === 'lane') {
        // Failed to change lanes in time: stop at the end and reroute from here.
        v.s = v.edge.length - 0.05;
        v.v = 0;
        this.reroute(v, false);
        break;
      }
      this.removeFromEdge(v.edge, v);
      v.s -= v.edge.length;
      v.ri++;
      v.edge = next;
      this.insertSorted(next, v);
      next.flow += 1;
      if (next.kind === 'conn') {
        if (next.head && next.head.state === 'red' && !v.emergency && !v.ranRed && this.cfg.ruleBreak > 0) {
          v.ranRed = true;
          this.redRuns++;
          this.events.emit('redRun', { v });
          v.quip = tk('Definitely saw the red light.');
          v.quipT = 6;
        }
        v.decisionFor = null;
        v.committed = false;
      } else {
        v.indicator = 0;
      }
    }
    this.placeVehicle(v);
  }

  /** Sample the vehicle's own route at an offset from its position (negative = behind). */
  private pathPoint(v: Vehicle, offset: number, out: { x: number; z: number; h: number }): void {
    let i = v.ri;
    let s = v.s + offset;
    const r = v.route;
    while (s < 0 && i > 0) {
      // Walking back across a lane change pair skips the parallel lane.
      if (i >= 2 && r[i].kind === 'lane' && r[i - 1].kind === 'lane') i -= 2; else i -= 1;
      s += r[i].length;
    }
    while (s > r[i].length && i < r.length - 1) {
      s -= r[i].length;
      i += r[i + 1].kind === 'lane' && r[i].kind === 'lane' && i + 2 < r.length ? 2 : 1;
    }
    r[i].sample(s, out);
  }

  private placeVehicle(v: Vehicle): void {
    // Heading follows the chord between front and rear axle points, so long vehicles track
    // through curves the way real ones do instead of swinging their ends outward.
    const wb = v.length * 0.31;
    this.pathPoint(v, wb, tmpF);
    this.pathPoint(v, -wb, tmpR);
    let h = Math.atan2(tmpF.x - tmpR.x, tmpF.z - tmpR.z);
    if (Math.hypot(tmpF.x - tmpR.x, tmpF.z - tmpR.z) < 0.2) { v.edge.sample(v.s, tmp); h = tmp.h; }
    if (Math.abs(v.lat) > 0.01) v.lat *= 0.9;
    else v.lat = 0;
    const off = v.lat + v.pull * (v.emergency ? -0.6 : 1);
    const rx = -Math.cos(h), rz = Math.sin(h);
    v.x = (tmpF.x + tmpR.x) / 2 + rx * off;
    v.z = (tmpF.z + tmpR.z) / 2 + rz * off;
    v.h = h;
    v.y = 0;
  }

  private deliver(v: Vehicle): void {
    const travel = this.time - v.spawnTime;
    this.delivered++;
    v.state = 'done';
    this.removeFromEdge(v.edge, v);
    if (v.emergency && v.deadline > 0) {
      this.events.emit('emergencyArrived', { v, late: this.time > v.deadline, delay: Math.max(0, travel - v.ideal) });
    }
    if (!v.tow) this.events.emit('delivered', { v, travel, wait: v.wait, ideal: v.ideal });
  }

  removeVehicle(v: Vehicle): void {
    if (v.state === 'drive') this.removeFromEdge(v.edge, v);
    if (v.state === 'crashed' && this.physics) this.physics.removeWreck(v);
    v.state = 'done';
  }

  /** Periodic perception: signals, lane changes, emergency pull-over, cross-traffic probe. */
  private perceive(v: Vehicle): void {
    const p = v.pers;
    // Upcoming junction connection
    let nc: Edge | null = null;
    if (v.edge.kind === 'lane') {
      const n1 = v.route[v.ri + 1];
      const n2 = v.route[v.ri + 2];
      nc = n1?.kind === 'conn' ? n1 : n2?.kind === 'conn' && n1?.kind === 'lane' ? n2 : null;
    }
    v.nextConn = nc;
    if (nc?.head) {
      const real = nc.head.state;
      if (v.pState !== real) {
        const miss = p.missSignalChance * (0.4 + this.cfg.ruleBreak) * (v.zoneOut > 0 ? 3 : 1);
        if (v.pState === null || !this.rng.chance(miss)) v.pState = real;
      }
    } else v.pState = null;

    // Re-evaluate junction decision with fresh perception.
    if (v.edge.kind === 'lane' && v.decisionFor && v.decisionFor === v.route[v.ri + 1]) {
      this.decide(v, v.edge, v.decisionFor, v.edge.length - v.s);
    }

    // Emergency vehicles behind: pull over.
    if (!v.emergency) {
      for (const em of this.vehicles) {
        if (!em.emergency || !em.siren || em.state !== 'drive' || em === v) continue;
        const dx = v.x - em.x, dz = v.z - em.z;
        const fx = Math.sin(em.h), fz = Math.cos(em.h);
        const along = dx * fx + dz * fz;
        const lateral = Math.abs(dx * fz - dz * fx);
        if (along > 0 && along < 38 && lateral < 3.2 && Math.cos(v.h - em.h) > 0.5) {
          v.yieldEmerg = 2.2;
          v.status = tk('Pulling over for an emergency vehicle');
        }
      }
    }

    if (v.edge.kind === 'conn' && v.edge.holdS > 0) {
      const ctrl = v.edge.junction?.signal;
      v.boxHold = v.s < v.edge.holdS + 0.5 && this.mustYield(v, v.edge, !!ctrl?.malfunction, true);
      if (v.boxHold) v.status = tk('Waiting to turn left');
    } else v.boxHold = false;

    // Lane changes (mandatory and discretionary).
    this.considerLaneChange(v);

    // Cross-traffic probe near junctions.
    v.probeAt = Infinity;
    const nearJunction = v.edge.kind === 'conn' || v.edge.length - v.s < 22;
    if (nearJunction && v.v > 0.5) this.probe(v);
  }

  private probe(v: Vehicle): void {
    // Chaos mode drivers are reckless: they often fail to check cross traffic.
    if (this.cfg.chaos && v.pers.id !== 'calm' && this.rng.chance(0.6)) return;
    const stop = (v.v * v.v) / (2 * v.spec.decel) + 6;
    const maxD = Math.min(24, stop + v.length / 2);
    const fx = Math.sin(v.h), fz = Math.cos(v.h);
    // walk route edges to sample probe points
    const ownEdges = new Set<Edge>();
    for (let i = v.ri; i < Math.min(v.route.length, v.ri + 3); i++) ownEdges.add(v.route[i]);
    for (let d = v.length / 2 + 1; d <= maxD; d += 2.2) {
      const pt = this.routePoint(v, d);
      if (!pt) break;
      const near = this.hash.query(pt.x, pt.z, 6, this.qbuf);
      for (const o of near) {
        if (o === v || o.state === 'done') continue;
        if (o.state === 'drive') {
          if (ownEdges.has(o.edge)) continue;
          const rel = (o.x - v.x) * fx + (o.z - v.z) * fz;
          if (rel < 0) continue;
          // Same direction of travel and not converging: ignore.
          if (Math.cos(o.h - v.h) > 0.85 && o.v >= v.v * 0.6) continue;
          // Two vehicles blocking each other inside a junction: lower id keeps right of way.
          if (o.edge.kind === 'conn' && v.edge.kind === 'conn' && o.v < 0.5 && o.obstacle === 'probe' && v.id < o.id) continue;
          if (v.emergency && o.yieldEmerg > 0) continue;
        }
        const ol = o.length / 2 + 0.6, ow = o.width / 2 + 0.6;
        const dx = pt.x - o.x, dz = pt.z - o.z;
        const sa = Math.sin(o.h), ca = Math.cos(o.h);
        const along = dx * sa + dz * ca, side = dx * ca - dz * sa;
        if (Math.abs(along) < ol && Math.abs(side) < ow + v.width / 2) {
          // A distracted or chaotic driver may not notice in time.
          if (v.zoneOut > 0 && this.rng.chance(0.6)) return;
          v.probeAt = v.odo + d - 0.5;
          return;
        }
      }
    }
  }

  private routePoint(v: Vehicle, d: number): { x: number; z: number } | null {
    let s = v.s + d;
    let i = v.ri;
    while (i < v.route.length) {
      const e = v.route[i];
      const next = v.route[i + 1];
      if (s <= e.length) { e.sample(s, tmp); return tmp; }
      s -= e.length;
      i += next && next.kind === 'lane' && e.kind === 'lane' ? 2 : 1;
    }
    return null;
  }

  /** Decide whether the vehicle may enter junction connection `conn`. Sets v.go. */
  private decide(v: Vehicle, _lane: Edge, conn: Edge, distToLine: number): void {
    const p = v.pers;
    if (v.committed) { v.go = true; return; }
    const stopDist = (v.v * v.v) / (2 * v.spec.decel);
    let go = true;
    let reason: Vehicle['stopReason'] = null;
    const head = conn.head;
    const ctrl = conn.junction?.signal;
    const caution = !!ctrl?.malfunction;
    if (head && ctrl && !caution) {
      const st = v.pState ?? head.state;
      if (st === 'red') {
        go = false;
        const rb = this.cfg.ruleBreak * (this.cfg.cameras ? 0.25 : 1) * (this.cfg.chaos ? 2 : 1);
        if (v.emergency && v.siren) {
          go = v.v < 4 && !this.conflictOccupied(conn, true);
        } else if (v.runRed) {
          go = true;
        } else if (head.age < 1.2 && distToLine < v.v * 0.9 && v.v > 6 && this.rng.chance(p.yellowRisk * rb)) {
          v.runRed = true; go = true; // late amber gambler
        } else if (v.waitingAtLine && v.stopT > 5 && v.patience < 0.12 && this.rng.chance(p.redRisk * rb * 0.25)) {
          if (!this.conflictOccupied(conn, false)) { v.runRed = true; go = true; v.quip = tk('Regretting every life decision.'); v.quipT = 6; }
        } else if (conn.turn === 'left' && distToLine < 4 && head.age < ctrl.timings.allRed * 0.8 && !this.mustYield(v, conn, false)) {
          go = true; // clearing a permissive left at the end of the phase
        } else if (this.cfg.rightOnRed && conn.turn === 'right' && v.stopT > 1.5) {
          go = !this.mustYield(v, conn, true) && !this.conflictOccupied(conn, false);
        }
      } else if (st === 'yellow') {
        const gamble = this.rng.chance(p.yellowRisk * this.cfg.ruleBreak) && distToLine < v.v * 2.6;
        const sneaker = conn.turn === 'left' && distToLine < 4;
        if (distToLine > stopDist + 1.5 && !gamble && !sneaker && !(v.emergency && v.siren)) go = false;
        if (sneaker && !this.mustYield(v, conn, false)) { v.committed = true; v.hesitate = 0; }
      }
    }
    if (!go) reason = 'signal';
    if (go && !(v.emergency && v.siren)) {
      if (!this.boxClear(v, conn) && !(p.id === 'aggressive' && this.rng.chance(0.3 * this.cfg.ruleBreak))) { go = false; reason = 'box'; }
    }
    // Zipper courtesy: let in a lower-priority driver who has waited a while at a merge or roundabout.
    if (go && !head && !(v.emergency && v.siren)) {
      if (v.courtesyUntil > this.time) {
        const w = this.vehicles.find((x) => x.id === v.courtesyFor);
        if (w && w.state === 'drive' && w.edge.kind === 'lane') { go = false; reason = 'yield'; }
      } else if (distToLine > stopDist + 1.5 && distToLine < 30) {
        for (const c of conn.conflicts) {
          const o = c.other;
          if (o.rank >= conn.rank) continue;
          const fl = o.fromLane!;
          const w = fl.vehicles[fl.vehicles.length - 1] as Vehicle | undefined;
          if (w && w.route[w.ri + 1] === o && w.waitingAtLine && w.stopT > 4 && w.stopReason === 'yield') {
            v.courtesyFor = w.id;
            v.courtesyUntil = this.time + 5;
            go = false;
            reason = 'yield';
            break;
          }
        }
      }
    }
    const reckless = this.cfg.chaos && (p.id === 'aggressive' || p.id === 'impatient' || p.id === 'distracted') && this.rng.chance(0.7);
    if (go && !reckless && this.mustYield(v, conn, caution)) {
      go = false;
      reason = 'yield';
      // Permissive left on green: pull into the box and wait there (one at a time).
      if (conn.holdS > 0 && head && !caution && head.state === 'green' && conn.vehicles.length === 0 && this.boxClear(v, conn)) go = true;
    }
    if (go && caution) {
      // Flashing yellow: treat as all-way yield, slow approach.
      if (v.v > 4 && distToLine > 3) { go = false; reason = 'yield'; }
    }
    if (go && v.hesitate > 0 && distToLine < 10) {
      v.hesitate -= Math.max(DT_PERCEIVE_MIN, p.reaction);
      if (v.hesitate > 0 && v.v < 3) { go = false; reason = 'hesitate'; }
    }
    v.go = go;
    v.stopReason = go ? null : reason;
    if (go && distToLine < Math.max(stopDist, 2.5)) v.committed = true;
    // Indicators before turns.
    v.indicator = conn.turn === 'left' ? -1 : conn.turn === 'right' || conn.turn === 'exit' ? 1 : 0;
  }

  private isActive(o: Edge): boolean {
    if (!o.head) return true;
    const ctrl = o.junction?.signal;
    if (ctrl?.malfunction) return true;
    return o.head.state !== 'red';
  }

  /** True when a higher-priority or physically present conflicting vehicle requires us to wait. */
  private mustYield(v: Vehicle, conn: Edge, allWay: boolean, inBox = false): boolean {
    const gapT = v.pers.gapAccept * (1 + this.cfg.rain * 0.3) * (v.patience < 0.3 ? 0.75 : 1) * Math.max(0.5, 1 - v.stopT / 45);
    for (const c of conn.conflicts) {
      const o = c.other;
      if (inBox && (c.merge || c.sSelf < v.s - 1)) continue;
      const higher = o.rank > conn.rank || (allWay && !c.merge);
      for (const ov of o.vehicles) {
        if (ov.s - ov.length / 2 > c.sOther + 1.5) continue; // tail already past the conflict point
        if (higher && this.isActive(o)) return true;
        const front = ov.s + ov.length / 2;
        if ((ov as Vehicle).boxHold && ov.v < 0.6 && (o.rank < conn.rank || (o.rank === conn.rank && v.id < ov.id))) continue; // holding for us
        if (front > c.sOther - 7 || ov.v > 0.3) return true; // occupied / moving through
        if (c.merge && !inBox) return true; // already committed to the merge
      }
      if (higher && this.isActive(o)) {
        const fl = o.fromLane!;
        for (let k = fl.vehicles.length - 1; k >= 0; k--) {
          const ov = fl.vehicles[k];
          if (ov.route[ov.ri + 1] !== o) continue;
          if (!ov.go && (ov as Vehicle).stopReason === 'signal') continue;
          if ((ov as Vehicle).courtesyFor === v.id && (ov as Vehicle).courtesyUntil > this.time) continue; // letting us in
          const d = fl.length - ov.s;
          if (d > 60) break;
          const eta = (d + c.sOther) / Math.max(ov.v, 3);
          // Time we need to get our whole vehicle through the conflict point from a near standstill.
          const need = c.sSelf + v.length - v.s * 0;
          const clearT = Math.sqrt((2 * need) / Math.max(0.6, v.spec.accel * v.pers.accelFactor)) * (v.v > 3 ? 0.6 : 1);
          if (eta < Math.max(gapT, clearT + 1)) return true;
          break; // only the nearest approaching vehicle matters
        }
      }
    }
    return false;
  }

  private conflictOccupied(conn: Edge, includeApproach: boolean): boolean {
    for (const c of conn.conflicts) {
      for (const ov of c.other.vehicles) if (ov.s < c.sOther + ov.length / 2 + 1) return true;
      if (includeApproach) {
        const fl = c.other.fromLane!;
        const last = fl.vehicles[fl.vehicles.length - 1];
        if (last && last.route[last.ri + 1] === c.other && fl.length - last.s < 18 && last.v > 3) return true;
      }
    }
    return false;
  }

  private boxClear(v: Vehicle, conn: Edge): boolean {
    const to = conn.toLane!;
    const need = v.length + 2.5;
    if (to.length < need + 2) return true;
    let space = to.length;
    if (to.vehicles.length) {
      const last = to.vehicles[0];
      space = last.s - last.length / 2;
      if (last.v > 2.5) space += 12;
    }
    for (const b of to.blockers) space = Math.min(space, b.s - 2);
    for (const c of to.inc) for (const o of c.vehicles) if (o !== v) space -= o.length + 1.5;
    return space > need;
  }

  private considerLaneChange(v: Vehicle): void {
    if (v.edge.kind !== 'lane') return;
    const next = v.route[v.ri + 1];
    const remaining = v.edge.length - v.s;
    if (next && next.kind === 'lane') {
      // Mandatory change.
      if (remaining < 6 + v.length && v.v < 0.5) {
        v.laneChangeWait += v.pers.reaction;
        if (v.laneChangeWait > 6) { v.laneChangeWait = 0; this.reroute(v, false); return; }
      }
      this.tryLaneChange(v, next, true);
      return;
    }
    // Discretionary: blocked ahead or slow queue.
    if (remaining < 15) return;
    let blockedAhead = false;
    for (const b of v.edge.blockers) if (b.s > v.s && b.s - v.s < 35) blockedAhead = true;
    const leader = v.edge.vehicles[v.edge.vehicles.indexOf(v) + 1] as Vehicle | undefined;
    const leaderBroken = leader && (leader.broken > 0 || leader.state !== 'drive');
    const slowQueue = leader && leader.v < 1.5 && leader.s - v.s < 14 && v.stopT > 2;
    if (!blockedAhead && !leaderBroken && !(slowQueue && this.rng.chance(v.pers.laneChangeEager * 0.35))) return;
    for (const sib of [v.edge.left, v.edge.right]) {
      if (!sib || sib.closed) continue;
      let sibBlocked = false;
      for (const b of sib.blockers) if (b.s > v.s - 5 && b.s - v.s < 40) sibBlocked = true;
      if (sibBlocked) continue;
      if (slowQueue && !blockedAhead && !leaderBroken && sib.vehicles.length >= v.edge.vehicles.length) continue;
      const rest = findRoute(this.net, sib, v.dest, { congestion: true });
      if (!rest) continue;
      if (this.tryLaneChange(v, sib, false)) {
        v.route = [sib, ...rest.slice(1)];
        v.ri = 0;
        v.decisionFor = null;
        return;
      }
    }
    if (blockedAhead || leaderBroken) {
      if (v.stopT > 6) this.reroute(v, true);
    }
  }

  private tryLaneChange(v: Vehicle, target: Edge, mandatory: boolean): boolean {
    const ratio = target.length / v.edge.length;
    const ts = v.s * ratio;
    if (ts > target.length - 2) return false;
    const safe = v.pers.id === 'aggressive' ? 0.6 : v.pers.id === 'inexperienced' ? 1.6 : 1;
    for (const o of target.vehicles) {
      const d = o.s - ts;
      const need = (o.length + v.length) / 2 + 1.5 + (d < 0 ? o.v * 0.9 * safe : v.v * 0.5 * safe);
      if (Math.abs(d) < need) return false;
    }
    for (const b of target.blockers) if (Math.abs(b.s - ts) < v.length + 3) return false;
    // perform
    const ox = v.x, oz = v.z;
    this.removeFromEdge(v.edge, v);
    if (mandatory) v.ri++;
    v.edge = target;
    v.s = ts;
    this.insertSorted(target, v);
    target.sample(ts, tmp);
    const rx = -Math.cos(tmp.h), rz = Math.sin(tmp.h);
    v.lat = (ox - tmp.x) * rx + (oz - tmp.z) * rz;
    v.indicator = v.lat > 0 ? -1 : 1;
    v.decisionFor = null;
    v.laneChangeWait = 0;
    this.events.emit('laneChange', { v });
    return true;
  }

  reroute(v: Vehicle, congestion: boolean): boolean {
    if (v.edge.kind !== 'lane' || v.state !== 'drive') return false;
    const avoid = (e: Edge) => (e.blockers.length ? 120 : 0);
    let route = v.tow ? null : findRoute(this.net, v.edge, v.dest, { congestion, avoid });
    if (!route && !v.tow) {
      for (const ex of this.net.exits) {
        route = findRoute(this.net, v.edge, ex, { congestion, avoid });
        if (route) { v.dest = ex; break; }
      }
    }
    if (!route) return false;
    v.route = route;
    v.ri = 0;
    v.decisionFor = null;
    v.committed = false;
    return true;
  }

  private updateStatus(v: Vehicle, gap: number): void {
    if (v.quipT > 0) return;
    if (v.emergency && v.siren) v.status = tk('Responding to an emergency');
    else if (v.yieldEmerg > 0) v.status = tk('Pulling over for an emergency vehicle');
    else if (v.waitingAtLine && v.pState === 'red') v.status = v.patience < 0.3 ? tk('Fuming at a red light') : tk('Waiting at a red light');
    else if (v.waitingAtLine) v.status = tk('Yielding to traffic');
    else if (v.v < 1 && gap < 10) v.status = v.patience < 0.3 ? tk('Stuck in traffic, honking') : tk('Queued in traffic');
    else if (v.indicator !== 0 && v.edge.kind === 'conn') v.status = v.indicator < 0 ? tk('Turning left') : tk('Turning right');
    else if (v.v > v.spec.maxSpeed * 0.9) v.status = tk('Speeding along');
    else v.status = tk('Cruising');
  }

  // ---------------------------------------------------------------- collisions
  private detectCollisions(): void {
    const vs = this.vehicles;
    const chaos = this.cfg.chaos;
    const minRel = chaos ? 1.6 : 3.4;
    for (const a of vs) {
      if (a.state !== 'drive') continue;
      const near = this.hash.query(a.x, a.z, 7, this.qbuf);
      for (const b of near) {
        if (b === a || b.state === 'done') continue;
        if (b.state === 'drive' && b.id < a.id) continue; // each pair once
        if ((a.emergency && b.yieldEmerg > 0) || (b.emergency && a.yieldEmerg > 0)) continue;
        if (a.tow && b.state === 'crashed') continue;
        if (!obbOverlap(a.x, a.z, a.h, a.length * 0.45, a.width * 0.4, b.x, b.z, b.h, b.length * 0.45, b.width * 0.4)) continue;
        const avx = Math.sin(a.h) * a.v, avz = Math.cos(a.h) * a.v;
        let bvx = 0, bvz = 0;
        if (b.state === 'drive') { bvx = Math.sin(b.h) * b.v; bvz = Math.cos(b.h) * b.v; }
        const rel = Math.hypot(avx - bvx, avz - bvz);
        if (b.state === 'drive' && a.edge === b.edge) continue; // same-lane contact is handled by following
        if (rel < (b.state === 'crashed' ? 1.4 : minRel)) continue;
        this.crash(a, b, avx, avz, bvx, bvz, rel);
      }
    }
  }

  private crash(a: Vehicle, b: Vehicle, avx: number, avz: number, bvx: number, bvz: number, rel: number): void {
    const secondary = b.state === 'crashed';
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    // Join an existing incident nearby or create one.
    let inc = this.incidents.find((i) => !i.cleared && Math.hypot(i.x - x, i.z - z) < 14);
    const clear = this.cfg.clearTime * (rel < 4 ? 0.6 : 1);
    if (!inc) {
      inc = { id: ++this.incidentId, x, z, wrecks: [], created: this.time, clearAt: this.time + clear, tow: null, towDispatched: false, cleared: false, lane: a.edge.kind === 'lane' ? a.edge : a.edge.toLane };
      this.incidents.push(inc);
      this.accidents++;
    } else inc.clearAt = Math.max(inc.clearAt, this.time + clear * 0.6);
    const intensity = this.cfg.physicsIntensity;
    // 1D impulse exchange along the contact normal with restitution; spin from offset impact.
    const ma = a.spec.mass, mb = secondary ? b.spec.mass * 1.5 : b.spec.mass;
    const nx0 = b.x - a.x, nz0 = b.z - a.z;
    const nl = Math.hypot(nx0, nz0) || 1;
    const nx = nx0 / nl, nz = nz0 / nl;
    const relN = (avx - bvx) * nx + (avz - bvz) * nz;
    const e = 0.25;
    const j = Math.max(0, ((1 + e) * relN) / (1 / ma + 1 / mb)) * intensity;
    const tA = (Math.sin(a.h) * nz - Math.cos(a.h) * nx) * 0.35;
    const tB = (Math.sin(b.h) * nz - Math.cos(b.h) * nx) * 0.35;
    const lift = rel > 9 && intensity > 1.2 ? (rel - 8) * 0.35 * intensity : rel > 11 ? 0.6 : 0;
    this.makeWreck(a, avx - (j / ma) * nx, avz - (j / ma) * nz, (tA * rel * intensity) / 2 + this.rng.range(-0.5, 0.5), lift, inc);
    if (!secondary) this.makeWreck(b, bvx + (j / mb) * nx, bvz + (j / mb) * nz, (-tB * rel * intensity) / 2 + this.rng.range(-0.5, 0.5), lift * 0.6, inc);
    else this.physics?.impulse(b, (j / mb) * nx, (j / mb) * nz, -tB * rel * 0.3);
    this.events.emit('crash', { x, z, impact: rel, a, b: secondary ? null : b, secondary, incident: inc });
  }

  private makeWreck(v: Vehicle, vx: number, vz: number, spin: number, lift: number, inc: Incident): void {
    if (v.state === 'drive') this.removeFromEdge(v.edge, v);
    v.state = 'crashed';
    v.braking = true;
    v.incident = inc.id;
    v.wreckTime = this.time;
    v.status = tk('Involved in an accident');
    v.siren = false;
    inc.wrecks.push(v);
    // Quaternion from heading
    v.qx = 0; v.qy = Math.sin(v.h / 2); v.qz = 0; v.qw = Math.cos(v.h / 2);
    if (this.physics) this.physics.addWreck(v, vx, vz, spin, lift);
  }

  private updateIncidents(dt: number): void {
    for (const inc of this.incidents) {
      if (inc.cleared) continue;
      // Keep the incident centered on its wrecks.
      let cx = 0, cz = 0;
      for (const w of inc.wrecks) { cx += w.x; cz += w.z; }
      if (inc.wrecks.length) { inc.x = cx / inc.wrecks.length; inc.z = cz / inc.wrecks.length; }
      if (this.cfg.towTrucks && !inc.towDispatched && this.time > inc.created + 2.5) {
        inc.towDispatched = true;
        this.dispatchTow(inc);
      }
      // Fallback clearance so the city can never stay blocked.
      const towLate = inc.tow && inc.tow.state === 'drive' ? 25 : 0;
      if (this.time > inc.clearAt + towLate && (!inc.tow || inc.tow.tow?.phase !== 'hook')) this.clearIncident(inc);
    }
    if (this.incidents.length > 40) this.incidents = this.incidents.filter((i) => !i.cleared);
    void dt;
  }

  private dispatchTow(inc: Incident): void {
    // Find the lane nearest to the incident and a route from the nearest entry.
    let best: Edge | null = null, bestD = Infinity, bestS = 0;
    for (const ix of this.nearbySamples(inc.x, inc.z, 14)) {
      const sm = this.edgeSamples[ix];
      if (sm.e.kind !== 'lane' || sm.e.ring) continue;
      const d = Math.hypot(sm.x - inc.x, sm.z - inc.z);
      if (d < bestD) { bestD = d; best = sm.e; bestS = sm.s; }
    }
    if (!best) return;
    let bestRoute: Edge[] | null = null, bestEntry: Edge | null = null, bestLen = Infinity;
    for (const entry of this.net.entries) {
      const r = findRoute(this.net, entry, null, { targetLane: best });
      if (r && r.length < bestLen) { bestLen = r.length; bestRoute = r; bestEntry = entry; }
    }
    if (!bestRoute || !bestEntry) return;
    // Continue onward to any exit after the incident.
    let onward: Edge[] | null = null;
    for (const ex of this.net.exits) { onward = findRoute(this.net, best, ex, {}); if (onward) break; }
    const full = onward ? [...bestRoute, ...onward.slice(1)] : bestRoute;
    const tow = this.spawnVehicle({ entry: bestEntry, kind: 'tow', force: false });
    if (!tow) { inc.towDispatched = false; return; }
    tow.route = full;
    tow.ri = 0;
    tow.dest = full[full.length - 1].to!;
    tow.tow = { incident: inc.id, phase: 'go', timer: 0 };
    tow.siren = false;
    tow.status = tk('On the way to clear an accident');
    inc.tow = tow;
    inc.lane = best;
    void bestS;
  }

  private clearIncident(inc: Incident): void {
    if (inc.cleared) return;
    inc.cleared = true;
    for (const w of inc.wrecks) {
      if (this.physics) this.physics.removeWreck(w);
      w.state = 'done';
    }
    if (inc.tow && inc.tow.tow) { inc.tow.tow.phase = 'leave'; inc.tow.status = tk('Hauling the wreck away'); }
    this.events.emit('incidentCleared', { incident: inc });
    this.refreshBlockers();
  }

  private nearbySamples(x: number, z: number, r: number): number[] {
    const out: number[] = [];
    const x0 = Math.floor((x - r) / 6), x1 = Math.floor((x + r) / 6);
    const z0 = Math.floor((z - r) / 6), z1 = Math.floor((z + r) / 6);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const arr = this.sampleGrid.get((ix + 4096) * 8192 + iz + 4096);
      if (arr) out.push(...arr);
    }
    return out;
  }

  /** Extra static blockers (roadworks cones, ducks) registered by events. */
  extraBlockers: { x: number; z: number; r: number; id: number }[] = [];

  private refreshBlockers(): void {
    for (const e of this.net.edges) if (e.blockers.length) e.blockers.length = 0;
    const add = (x: number, z: number, r: number, id: number) => {
      const best = new Map<Edge, { s: number; d: number }>();
      for (const ix of this.nearbySamples(x, z, r + 2)) {
        const sm = this.edgeSamples[ix];
        const d = Math.hypot(sm.x - x, sm.z - z);
        if (d > r) continue;
        const cur = best.get(sm.e);
        if (!cur || d < cur.d) best.set(sm.e, { s: sm.s, d });
      }
      for (const [e, b] of best) e.blockers.push({ s: b.s, id });
    };
    for (const v of this.vehicles) {
      if (v.state === 'crashed') add(v.x, v.z, Math.max(2.4, v.width / 2 + 1.7), v.incident);
      else if (v.state === 'drive' && v.broken > 0 && v.v < 0.5) add(v.x, v.z, 0.1, -1);
    }
    for (const b of this.extraBlockers) add(b.x, b.z, b.r, b.id);
  }

  private updateHeadStats(): void {
    for (const j of this.net.junctions.values()) {
      for (const h of j.heads) {
        let q = 0, mw = 0;
        for (const l of h.lanes) {
          for (const o of l.vehicles as Vehicle[]) {
            if (o.v < 1.2 && l.length - o.s < 60) { q++; mw = Math.max(mw, o.stopT); }
          }
        }
        h.queue = q;
        h.maxWait = mw;
      }
    }
  }

  // ---------------------------------------------------------------- queries
  vehicleAt(x: number, z: number, r = 3): Vehicle | null {
    let best: Vehicle | null = null, bestD = r;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  nearVehicles(x: number, z: number, r: number): Vehicle[] {
    return this.hash.query(x, z, r, []);
  }

  stoppedFraction(): number {
    if (!this.vehicles.length) return 0;
    let n = 0;
    for (const v of this.vehicles) if (v.state === 'drive' && v.v < 1) n++;
    return n / this.vehicles.length;
  }

  averageActiveWait(): number {
    let t = 0, n = 0;
    for (const v of this.vehicles) if (v.state === 'drive' && !v.tow) { t += v.wait; n++; }
    return n ? t / n : 0;
  }

  headQueue(h: SignalHead) { return h.queue; }

  triggerBreakdown(): Vehicle | null {
    const cands = this.vehicles.filter((v) => v.state === 'drive' && !v.emergency && !v.tow && v.edge.kind === 'lane' && v.edge.length - v.s > 25 && v.s > 10 && v.v > 3);
    if (!cands.length) return null;
    const v = this.rng.pick(cands);
    v.broken = 22;
    v.quip = tk('Should have checked the oil.');
    v.quipT = 8;
    this.events.emit('breakdown', { v });
    return v;
  }

  /** Player taps a broken-down vehicle: it is towed away immediately (costs a little money upstream). */
  towNow(v: Vehicle): void {
    if (v.broken > 0) { v.broken = 0; this.removeVehicle(v); }
  }

  reset(): void {
    for (const v of this.vehicles) if (v.state === 'crashed' && this.physics) this.physics.removeWreck(v);
    for (const e of this.net.edges) { e.vehicles.length = 0; e.blockers.length = 0; e.flow = 0; e.closed = false; }
    this.vehicles = [];
    this.incidents = [];
    this.extraBlockers = [];
    this.pendingSpawns.clear();
    this.time = 0;
    this.delivered = this.accidents = this.gaveUp = this.redRuns = this.backlog = 0;
    this.spawnAcc = 0;
  }
}
