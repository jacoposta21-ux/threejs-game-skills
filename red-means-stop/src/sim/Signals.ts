import { OPPOSITE, SIDE_DIR, type Side } from '../core/math';
import type { Edge, Junction, Crosswalk } from './Network';

export type LightState = 'red' | 'yellow' | 'green';
export type SignalMode = 'manual' | 'auto' | 'smart';

let headIds = 0;

export class SignalHead {
  readonly id = headIds++;
  state: LightState = 'red';
  conns: Edge[] = [];
  /** World placement of the pole base and the direction the lamps face. */
  x = 0;
  z = 0;
  armX = 0;
  armZ = 0;
  facing = 0;
  /** Seconds since last state change (for animation and UI). */
  age = 0;
  /** Live queue metrics written by the traffic sim. */
  queue = 0;
  maxWait = 0;
  turns = new Set<string>();
  constructor(public readonly junction: Junction, public readonly side: Side, public readonly lanes: Edge[]) {}
  setState(s: LightState) {
    if (s !== this.state) {
      this.state = s;
      this.age = 0;
    }
  }
}

export interface SignalTimings {
  yellow: number;
  allRed: number;
  autoGreen: number;
  minGreen: number;
  maxGreen: number;
}

export const DEFAULT_TIMINGS: SignalTimings = { yellow: 2.4, allRed: 1.3, autoGreen: 14, minGreen: 5, maxGreen: 32 };

/**
 * Owns the heads of one junction. In career mode heads change by phase with a yellow and
 * all-red clearance, so conflicting greens never coexist. In independent (chaos) mode every
 * head toggles on its own and conflicting greens are allowed.
 */
export class SignalController {
  phases: SignalHead[][] = [];
  phase = 0;
  target = 0;
  stage: 'stable' | 'yellow' | 'allred' = 'stable';
  stageTimer = 0;
  greenTime = 0;
  mode: SignalMode = 'manual';
  independent = false;
  malfunction = false;
  malfunctionTime = 0;
  timings: SignalTimings = { ...DEFAULT_TIMINGS };
  /** Optional offset used by green-wave coordination. */
  waveOffset = 0;
  /** Phase index whose heads are all red and every crosswalk may walk (scramble/ped phase). */
  walkPhase = -1;
  /** Emergency pre-emption request (phase index) or -1. */
  preempt = -1;
  switches = 0;
  private headTarget = new Map<SignalHead, LightState>();
  private headTimer = new Map<SignalHead, number>();

  constructor(public readonly junction: Junction, public readonly heads: SignalHead[], scramble: boolean) {
    const has = (s: Side) => heads.find((h) => h.side === s);
    if (junction.kind === 'crossing') {
      this.phases = [heads.slice(), []];
      this.walkPhase = 1;
    } else {
      const ns = [has('N'), has('S')].filter(Boolean) as SignalHead[];
      const ew = [has('E'), has('W')].filter(Boolean) as SignalHead[];
      // Order so that the phase with more heads goes first.
      if (ns.length) this.phases.push(ns);
      if (ew.length) this.phases.push(ew);
      if (scramble) {
        this.phases.push([]);
        this.walkPhase = this.phases.length - 1;
      }
    }
    this.phase = 0;
    this.target = 0;
    for (const h of this.phases[0] ?? []) h.setState('green');
  }

  get transitioning() { return this.stage !== 'stable'; }

  isGreenPhaseFor(head: SignalHead): boolean {
    return this.phases[this.phase]?.includes(head) ?? false;
  }

  /** Player interaction: request a change on this head. Returns a short feedback label. */
  request(head: SignalHead): string {
    if (this.malfunction) return 'malfunction';
    if (this.independent) {
      const cur = this.headTarget.get(head) ?? head.state;
      if (head.state === 'green' || cur === 'green') {
        this.headTarget.set(head, 'red');
        if (head.state === 'green') { head.setState('yellow'); this.headTimer.set(head, this.timings.yellow * 0.7); }
        return 'stop';
      }
      this.headTarget.set(head, 'green');
      head.setState('green');
      this.headTimer.delete(head);
      this.switches++;
      return 'go';
    }
    if (head.state === 'green' && this.stage === 'stable') {
      // Turn this approach red: advance to the next phase that does not include it.
      const next = this.nextPhaseWithout(head);
      this.goTo(next);
      return 'stop';
    }
    if (this.stage !== 'stable' && this.phases[this.target]?.includes(head)) return 'pending';
    const idx = this.phaseFor(head);
    if (idx === this.phase && this.stage === 'stable') return 'green';
    this.goTo(idx);
    return 'go';
  }

  /** Request a specific phase (auto timers, emergency pre-emption, tutorial). */
  goTo(idx: number): void {
    if (idx < 0 || idx >= this.phases.length) return;
    if (this.stage === 'stable' && idx === this.phase) return;
    if (this.stage !== 'stable' && idx === this.target) return;
    this.target = idx;
    this.switches++;
    const clearing = this.heads.filter((h) => h.state === 'green' && !this.phases[idx].includes(h));
    if (clearing.length) {
      for (const h of clearing) h.setState('yellow');
      this.stage = 'yellow';
      this.stageTimer = this.timings.yellow;
    } else if (this.stage !== 'yellow') {
      this.stage = 'allred';
      this.stageTimer = this.heads.some((h) => h.state === 'yellow') ? this.timings.yellow : this.timings.allRed * 0.5;
    }
  }

  private phaseFor(head: SignalHead): number {
    const n = this.phases.length;
    for (let k = 1; k <= n; k++) {
      const idx = (this.phase + k) % n;
      if (this.phases[idx].includes(head)) return idx;
    }
    return this.phase;
  }

  private nextPhaseWithout(head: SignalHead): number {
    const n = this.phases.length;
    let best = -1, bestQ = -1;
    for (let k = 1; k < n; k++) {
      const idx = (this.phase + k) % n;
      if (this.phases[idx].includes(head)) continue;
      const q = this.phases[idx].reduce((a, h) => a + h.queue, 0) + (idx === this.walkPhase ? 0.5 : 0);
      if (q > bestQ) { bestQ = q; best = idx; }
    }
    return best >= 0 ? best : (this.phase + 1) % n;
  }

  setMalfunction(on: boolean): void {
    this.malfunction = on;
    this.malfunctionTime = 0;
    if (on) {
      for (const h of this.heads) h.setState('yellow');
      this.stage = 'stable';
    } else {
      for (const h of this.heads) h.setState('red');
      this.phase = 0;
      this.target = 0;
      this.stage = 'allred';
      this.stageTimer = this.timings.allRed;
    }
  }

  update(dt: number, time: number): void {
    for (const h of this.heads) h.age += dt;
    if (this.malfunction) {
      this.malfunctionTime += dt;
      return;
    }
    if (this.independent) {
      for (const [h, t] of this.headTimer) {
        const left = t - dt;
        if (left <= 0) {
          this.headTimer.delete(h);
          if (h.state === 'yellow') h.setState(this.headTarget.get(h) === 'green' ? 'green' : 'red');
        } else this.headTimer.set(h, left);
      }
      return;
    }
    if (this.stage === 'yellow') {
      this.stageTimer -= dt;
      if (this.stageTimer <= 0) {
        for (const h of this.heads) if (h.state === 'yellow') h.setState('red');
        this.stage = 'allred';
        this.stageTimer = this.timings.allRed;
      }
      return;
    }
    if (this.stage === 'allred') {
      this.stageTimer -= dt;
      if (this.stageTimer <= 0) {
        this.phase = this.target;
        for (const h of this.heads) h.setState(this.phases[this.phase].includes(h) ? 'green' : 'red');
        this.stage = 'stable';
        this.greenTime = 0;
      }
      return;
    }
    this.greenTime += dt;
    if (this.preempt >= 0) {
      if (this.preempt !== this.phase && this.greenTime > 1.5) this.goTo(this.preempt);
      return;
    }
    if (this.mode === 'auto') {
      const cycle = this.timings.autoGreen + this.waveOffset;
      if (this.greenTime >= cycle) {
        this.waveOffset = 0;
        this.goTo((this.phase + 1) % this.phases.length);
      }
    } else if (this.mode === 'smart') {
      const cur = this.phases[this.phase];
      const curDemand = cur.reduce((a, h) => a + h.queue, 0);
      let best = -1, bestScore = 0;
      for (let i = 0; i < this.phases.length; i++) {
        if (i === this.phase) continue;
        const ph = this.phases[i];
        const score = ph.reduce((a, h) => a + h.queue + h.maxWait / 8, 0) + (i === this.walkPhase ? pedDemand(this.junction) : 0);
        if (score > bestScore) { bestScore = score; best = i; }
      }
      if (best >= 0) {
        const min = this.timings.minGreen;
        if ((this.greenTime > min && bestScore > curDemand * 1.4 + 1.5) || this.greenTime > this.timings.maxGreen) this.goTo(best);
      }
    }
    void time;
  }

  /** Whether pedestrians may start crossing this crosswalk now. */
  walkAllowed(cw: Crosswalk): boolean {
    if (this.malfunction || this.stage !== 'stable') return false;
    if (this.walkPhase >= 0 && this.phase === this.walkPhase) return true;
    if (this.junction.kind === 'crossing') return false;
    const own = this.heads.find((h) => h.side === cw.side);
    const opp = this.heads.find((h) => h.side === OPPOSITE[cw.side]);
    const ownRed = !own || own.state === 'red';
    const oppRed = !opp || opp.state === 'red';
    return ownRed && oppRed && this.heads.some((h) => h.state === 'green');
  }

  /** Remaining walk time hint (seconds) for pedestrians deciding whether to start. */
  walkTimeLeft(): number {
    if (this.mode === 'auto') return Math.max(0, this.timings.autoGreen - this.greenTime);
    return 8;
  }
}

function pedDemand(j: Junction): number {
  let n = 0;
  for (const cw of j.crosswalks) n += (cw as Crosswalk & { waiting?: number }).waiting ?? 0;
  return n * 0.8;
}

/** Create heads for every approach with incoming lanes and attach a controller. */
export function installSignals(j: Junction, scramble = false): SignalController | null {
  if (j.kind !== 'signal' && j.kind !== 'crossing') return null;
  const heads: SignalHead[] = [];
  for (const [side, lanes] of j.incoming) {
    const head = new SignalHead(j, side, lanes);
    const road = j.roads.get(side)!;
    const [dx, dz] = SIDE_DIR[side];
    // Right of incoming travel (travel = -dir) is (dz, -dx).
    const rx = dz, rz = -dx;
    const along = j.kind === 'crossing' ? j.mouth - 0.6 : j.mouth - 0.4;
    const lateral = road.halfWidth + 1.3;
    head.x = j.x + dx * along + rx * lateral;
    head.z = j.z + dz * along + rz * lateral;
    // Mast arm reaches over the incoming lanes.
    const laneCenter = road.def.oneWay ? 0 : road.halfWidth / 2;
    head.armX = j.x + dx * along + rx * laneCenter;
    head.armZ = j.z + dz * along + rz * laneCenter;
    head.facing = Math.atan2(dx, dz);
    for (const l of lanes) for (const c of l.out) {
      c.head = head;
      head.conns.push(c);
      head.turns.add(c.turn);
    }
    heads.push(head);
  }
  if (!heads.length) return null;
  j.heads = heads;
  const ctrl = new SignalController(j, heads, scramble);
  j.signal = ctrl;
  return ctrl;
}
