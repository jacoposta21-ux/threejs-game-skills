import { Rng, clamp } from '../core/math';
import { t, tk } from '../i18n';
import type { Junction } from '../sim/Network';
import type { SignalController, SignalHead } from '../sim/Signals';
import type { Vehicle } from '../sim/Vehicle';
import type { VehicleKind } from '../sim/VehicleTypes';
import type { SaveData } from '../save/Save';
import type { EventId, LevelDef, Objective } from './levels';
import type { UpgradeId } from './Upgrades';
import type { World } from './World';

export type Mode = 'career' | 'chaos' | 'sandbox' | 'emergency';

export interface SandboxSettings {
  density: number; // spawn multiplier 0.2..3
  aggression: number; // 0..1 shifts the personality mix
  spawnRate: number; // vehicles/min base
  weather: 'clear' | 'rain';
  timeOfDay: 'day' | 'dusk' | 'night';
  pedestrians: number; // count
  physics: number; // crash intensity 0.5..2.5
  emergency: number; // emergency vehicles per minute
  independent: boolean; // chaos-style independent lights
}

export const DEFAULT_SANDBOX: SandboxSettings = {
  density: 1, aggression: 0.3, spawnRate: 18, weather: 'clear', timeOfDay: 'day', pedestrians: 30, physics: 1, emergency: 0.2, independent: false,
};

export interface SessionHooks {
  toast(text: string, kind?: 'info' | 'good' | 'bad' | 'warn' | 'event', icon?: string): void;
  float(x: number, z: number, text: string, kind: 'money' | 'bad' | 'combo' | 'info'): void;
  banner(title: string, sub?: string): void;
  shake(amp: number): void;
  slowmo(x: number, z: number, dur: number): void;
  sound(name: string, x?: number, z?: number, a?: number): void;
  setRain(r: number): void;
  setTimeOfDay(t: 'day' | 'dusk' | 'night'): void;
  roadworks(x: number, z: number, on: boolean, id: number): void;
  ducks(list: { x: number; z: number; h: number }[]): void;
}

export interface ObjectiveStatus {
  label: string;
  value: string;
  met: boolean;
  failed: boolean;
}

export interface SessionResult {
  mode: Mode;
  levelId: number;
  passed: boolean;
  stars: number;
  starFlags: boolean[];
  delivered: number;
  goal: number;
  avgWait: number;
  accidents: number;
  efficiency: number;
  money: number;
  score: number;
  closeCalls: number;
  pedHits: number;
  emergencyOnTime: number;
  emergencyLate: number;
  reason: string;
  newBest: boolean;
  bestScore: number;
  time: number;
}

interface ActiveEvent {
  id: EventId;
  until: number;
  data?: Record<string, unknown>;
}

const EVENT_INFO: Record<EventId, { title: string; icon: string; warn: string; major: boolean }> = {
  rushHour: { title: tk('Rush hour!'), icon: '🕗', warn: tk('Rush hour starts in 5 seconds'), major: true },
  rain: { title: tk('Rain shower'), icon: '🌧', warn: tk('Clouds are rolling in…'), major: false },
  malfunction: { title: tk('Signal malfunction'), icon: '⚡', warn: tk('Power flicker detected'), major: true },
  breakdown: { title: tk('Breakdown'), icon: '🛠', warn: '', major: false },
  roadworks: { title: tk('Roadworks'), icon: '🚧', warn: tk('Road crew arriving'), major: true },
  emergency: { title: tk('Emergency call'), icon: '🚨', warn: '', major: false },
  eventEnding: { title: tk('Concert just ended'), icon: '🎤', warn: tk('A big event is letting out soon'), major: true },
  surge: { title: tk('Shift change'), icon: '🏭', warn: tk('Factory shift change incoming'), major: true },
  ducks: { title: tk('Duck crossing!'), icon: '🦆', warn: '', major: false },
};

/**
 * Rules for one play session on a World: mode logic, scoring, economy, the transparent efficiency
 * meter, objectives and stars, dynamic events, emergency pre-emption and green-wave coordination.
 */
export class Session {
  time = 0;
  score = 0;
  money = 0;
  delivered = 0;
  efficiency = 100;
  effReason = '';
  effParts = { wait: 1, flow: 1, safety: 1, backlog: 1 };
  private effAccum = 0;
  private effSamples = 0;
  private effTimer = 0;
  private lowEffTime = 0;
  private waitSum = 0;
  private recentCrashes: number[] = [];
  private recentPedHits: number[] = [];
  combo = 0;
  private comboT = 0;
  bestCombo = 0;
  emergencyOnTime = 0;
  emergencyLate = 0;
  private emergencyNext = 0;
  pedHits = 0;
  ended = false;
  result: SessionResult | null = null;
  activeEvents: ActiveEvent[] = [];
  private nextEventAt: number;
  private pendingEvent: { id: EventId; at: number } | null = null;
  private rng: Rng;
  private deliveredStreak = 0;
  private lastDeliverSound = 0;
  readonly duration: number;
  goal: number;
  private offs: (() => void)[] = [];
  lightsSwitched = 0;
  private ambulanceSent = false;
  propertyDamage = 0;
  private roadworkId = 1000;
  speedMultiplier = 1;
  emergencyTracked = new Set<number>();
  tutorialActive = false;

  constructor(
    readonly mode: Mode,
    readonly level: LevelDef,
    readonly world: World,
    private save: SaveData,
    private hooks: SessionHooks,
    readonly sandbox: SandboxSettings = { ...DEFAULT_SANDBOX },
  ) {
    this.rng = new Rng(level.id * 31 + (mode === 'chaos' ? 7 : 3));
    this.duration = mode === 'chaos' ? 150 : mode === 'emergency' ? 180 : mode === 'sandbox' ? Infinity : level.duration;
    this.goal = mode === 'career' ? level.goal : mode === 'emergency' ? 6 : 0;
    this.nextEventAt = level.firstEventAt;
    this.configure();
    this.bind();
  }

  has(u: UpgradeId) { return (this.save.upgrades[u] ?? 0) > 0; }

  private configure() {
    const w = this.world, cfg = w.sim.cfg;
    cfg.cameras = this.has('trafficCameras');
    cfg.rightOnRed = this.has('rightTurnLanes');
    cfg.emergencyPriority = this.has('emergencyPriority');
    cfg.clearTime = this.has('rapidTow') ? 9 : 16;
    w.peds.hurry = this.has('pedSignals') ? 1.25 : 1;
    if (this.has('pedSignals')) for (const p of w.peds.peds) p.jaywalker = false;
    for (const c of w.signals) { c.mode = 'manual'; c.independent = false; }
    if (this.mode === 'chaos') {
      cfg.chaos = true;
      cfg.ruleBreak = Math.max(0.8, cfg.ruleBreak);
      cfg.physicsIntensity = 1.8;
      cfg.spawnRate = Math.max(cfg.spawnRate * 1.5, 24);
      cfg.maxVehicles = Math.max(cfg.maxVehicles, 110);
      cfg.personalities = { aggressive: 3, impatient: 3, distracted: 2, calm: 1, inexperienced: 1 };
      cfg.clearTime = 10;
      for (const c of w.signals) c.independent = true;
    } else if (this.mode === 'sandbox') {
      this.applySandbox();
    } else if (this.mode === 'emergency') {
      cfg.emergencyRate = 0;
      cfg.spawnRate *= 0.9;
      this.emergencyNext = 6;
    }
  }

  applySandbox() {
    const s = this.sandbox, cfg = this.world.sim.cfg;
    cfg.spawnRate = s.spawnRate;
    this.world.sim.spawnMultiplier = s.density;
    const a = s.aggression;
    cfg.personalities = { calm: 4 * (1 - a) + 0.2, professional: 2 * (1 - a) + 0.2, inexperienced: 1, distracted: 1 + a, impatient: 1 + a * 3, aggressive: 0.3 + a * 4 };
    cfg.ruleBreak = 0.15 + a * 0.85;
    cfg.rain = s.weather === 'rain' ? 0.8 : 0;
    cfg.physicsIntensity = s.physics;
    cfg.chaos = s.independent;
    cfg.emergencyRate = s.emergency;
    cfg.maxVehicles = 220;
    this.world.peds.setTarget(s.pedestrians);
    this.world.peds.rain = cfg.rain;
    for (const c of this.world.signals) {
      c.independent = s.independent;
      if (s.independent) c.mode = 'manual';
    }
    this.hooks.setRain(cfg.rain);
    this.hooks.setTimeOfDay(s.timeOfDay);
  }

  private bind() {
    const ev = this.world.sim.events;
    const on = <K extends Parameters<typeof ev.on>[0]>(k: K, fn: Parameters<typeof ev.on<K>>[1]) => {
      ev.on(k, fn);
      this.offs.push(() => ev.off(k, fn));
    };
    on('delivered', ({ v, travel, wait, ideal }) => this.onDelivered(v, travel, wait, ideal));
    on('crash', (e) => this.onCrash(e.x, e.z, e.impact, e.a, e.b, e.secondary));
    on('honk', ({ v }) => this.hooks.sound('honk', v.x, v.z, v.pers.id === 'aggressive' ? 0.85 : 1.05));
    on('skid', ({ v }) => this.hooks.sound('skid', v.x, v.z));
    on('redRun', ({ v }) => {
      if (this.rng.chance(0.35) && this.mode !== 'chaos') this.hooks.float(v.x, v.z, t('RED LIGHT RUNNER!'), 'bad');
    });
    on('gaveUp', ({ v }) => {
      this.score = Math.max(0, this.score - 15);
      this.hooks.float(v.x, v.z, t('Gave up waiting'), 'bad');
    });
    on('emergencyArrived', ({ v, late }) => this.onEmergencyArrived(v, late));
    on('incidentCleared', ({ incident }) => this.hooks.float(incident.x, incident.z, t('Cleared'), 'info'));
    on('breakdown', ({ v }) => {
      this.hooks.toast(t('A car broke down — tap it to call a tow ($20)'), 'event', '🛠');
      this.hooks.float(v.x, v.z, t('Breakdown!'), 'bad');
    });
    const pe = this.world.peds.events;
    const ph = ({ ped, x, z }: { ped: unknown; speed: number; x: number; z: number }) => {
      void ped;
      this.pedHits++;
      this.recentPedHits.push(this.time);
      this.score = Math.max(0, this.score - (this.mode === 'chaos' ? 150 : 80));
      this.hooks.float(x, z, t(this.mode === 'chaos' ? tk('No points for pedestrians! −150') : tk('Pedestrian knocked over! −80')), 'bad');
      this.hooks.sound('pedYelp', x, z);
    };
    pe.on('hit', ph);
    this.offs.push(() => pe.off('hit', ph));
    const cc = ({ ped }: { ped: { x: number; z: number } }) => {
      this.hooks.float(ped.x, ped.z, t('Close call!'), 'bad');
      this.hooks.sound('pedYelp', ped.x, ped.z, 0.6);
    };
    pe.on('closeCall', cc as never);
    this.offs.push(() => pe.off('closeCall', cc as never));
  }

  // ------------------------------------------------------------------ scoring
  private onDelivered(v: Vehicle, travel: number, wait: number, ideal: number) {
    if (v.tow) return;
    this.delivered++;
    this.waitSum += wait;
    const ratio = travel / Math.max(1, ideal);
    const factor = ratio < 1.5 ? 1.25 : ratio < 2.5 ? 1 : ratio < 4 ? 0.75 : 0.5;
    const cash = Math.round(v.spec.reward * factor * (this.mode === 'chaos' ? 0.3 : 1));
    this.money += cash;
    this.score += Math.round(10 * factor * (v.spec.reward / 10));
    this.deliveredStreak++;
    if (this.time - this.lastDeliverSound > 0.25) {
      this.lastDeliverSound = this.time;
      this.hooks.sound('delivered', v.x, v.z, this.deliveredStreak);
    }
    if (cash > 0 && this.mode !== 'chaos') this.hooks.float(v.x, v.z, `+$${cash}`, 'money');
    if (this.mode === 'career' && this.delivered === this.goal) {
      this.hooks.sound('objective');
    }
  }

  private onCrash(x: number, z: number, impact: number, a: Vehicle, b: Vehicle | null, secondary: boolean) {
    this.recentCrashes.push(this.time);
    this.hooks.sound('crash', x, z, impact);
    this.hooks.shake(Math.min(1.6, 0.3 + impact * 0.08));
    void a; void b;
    if (this.mode === 'chaos' || (this.mode === 'sandbox' && this.sandbox.independent)) {
      this.combo = this.comboT > 0 ? this.combo + 1 : 1;
      this.comboT = 3.5;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      const base = Math.round(60 + impact * 12);
      const chain = secondary ? 60 : 0;
      const pts = Math.round((base + chain) * (1 + (this.combo - 1) * 0.5));
      this.score += pts;
      const label = secondary ? `${t('PILE-UP')} +${pts}` : this.combo > 1 ? `${t('CRASH')} ×${this.combo} +${pts}` : `${t('CRASH')} +${pts}`;
      this.hooks.float(x, z, label, 'combo');
      if (this.combo > 1) this.hooks.sound('combo', x, z, this.combo);
      if (impact > 8.5 || this.combo >= 3) this.hooks.slowmo(x, z, 1.3);
    } else {
      this.score = Math.max(0, this.score - (secondary ? 25 : 50));
      this.money = Math.max(0, this.money - 10);
      this.hooks.float(x, z, t(secondary ? tk('Pile-up!') : tk('Accident! −50')), 'bad');
    }
  }

  onPropertyHit(x: number, z: number, speed: number) {
    if (this.mode !== 'chaos') return;
    this.propertyDamage++;
    const pts = Math.round(25 + speed * 6);
    this.score += pts;
    this.hooks.float(x, z, `${t('PROPERTY DAMAGE')} +${pts}`, 'combo');
  }

  private onEmergencyArrived(v: Vehicle, late: boolean) {
    if (!this.emergencyTracked.has(v.id) && this.mode !== 'emergency') {
      // ambient emergency traffic in career still counts toward emergency objectives
    }
    if (late) {
      this.emergencyLate++;
      this.hooks.float(v.x, v.z, t('Arrived late'), 'bad');
      this.hooks.sound('error');
    } else {
      this.emergencyOnTime++;
      const bonus = this.mode === 'emergency' ? 150 : 40;
      this.score += bonus;
      this.money += this.mode === 'emergency' ? 30 : 15;
      this.hooks.float(v.x, v.z, `${t('On time!')} +${bonus}`, 'money');
      this.hooks.sound('objective');
    }
    if (this.mode === 'emergency' && this.emergencyLate >= 3) this.finish(false, t('Three emergency vehicles arrived late.'));
  }

  // ------------------------------------------------------------------ player actions
  /** Tap on a signal head. Returns the feedback label for UI/audio. */
  tapHead(head: SignalHead): string {
    const ctrl = head.junction.signal;
    if (!ctrl) return 'none';
    if (ctrl.malfunction) {
      // send a technician: repairs in a few seconds
      const ev = this.activeEvents.find((e) => e.id === 'malfunction' && e.data?.ctrl === ctrl);
      if (ev && !ev.data?.repairing) {
        ev.data!.repairing = true;
        ev.until = Math.min(ev.until, this.time + 5);
        this.hooks.toast(t('Technician dispatched — back online in 5 s'), 'info', '🔧');
        return 'repair';
      }
      return 'malfunction';
    }
    if (ctrl.mode !== 'manual' && !ctrl.independent) {
      ctrl.mode = 'manual';
      this.hooks.toast(t('Junction switched to MANUAL'), 'info', '✋');
    }
    const r = ctrl.request(head);
    if (r !== 'pending' && r !== 'none') this.lightsSwitched++;
    return r;
  }

  setJunctionMode(ctrl: SignalController, mode: 'manual' | 'auto' | 'smart'): boolean {
    if (mode === 'auto' && !this.has('autoTimers')) return false;
    if (mode === 'smart' && !this.has('smartSensors')) return false;
    if (ctrl.independent) return false;
    ctrl.mode = mode;
    if (mode === 'auto' && this.has('greenWave')) this.applyGreenWave();
    return true;
  }

  /** Offsets AUTO timers along shared corridors so platoons meet consecutive greens. */
  private applyGreenWave() {
    const autos = this.world.signals.filter((c) => c.mode === 'auto' && c.junction.kind === 'signal');
    if (autos.length < 2) return;
    const ref = autos[0];
    const cycle = (ref.timings.autoGreen + ref.timings.yellow + ref.timings.allRed) * Math.max(1, ref.phases.length);
    for (const c of autos) {
      if (c === ref) continue;
      const d = Math.hypot(c.junction.x - ref.junction.x, c.junction.z - ref.junction.z);
      const travel = d / 11;
      c.waveOffset = travel % cycle;
    }
    this.hooks.toast(t('Green wave synchronized'), 'good', '〰');
  }

  // ------------------------------------------------------------------ per-step update
  step(dt: number) {
    if (this.ended) return;
    this.time += dt;
    const sim = this.world.sim;
    // traffic ramps up as the level goes on
    if (this.mode === 'career') sim.spawnMultiplier = this.eventSpawnMultiplier() * (1 + (this.time / 60) * this.level.ramp);
    else if (this.mode === 'chaos') sim.spawnMultiplier = this.eventSpawnMultiplier() * (1 + this.time / 90);
    else if (this.mode === 'emergency') sim.spawnMultiplier = this.eventSpawnMultiplier();
    else sim.spawnMultiplier = this.sandbox.density * this.eventSpawnMultiplier();
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; }
    this.updateEfficiency(dt);
    this.updatePreemption();
    if (this.mode === 'career' || this.mode === 'emergency') this.updateEvents();
    else if (this.mode === 'sandbox') this.updateEventEnds();
    if (this.mode === 'emergency') this.updateEmergencyDispatch();
    if (this.mode === 'career' && this.level.ambulanceAt && !this.ambulanceSent && this.time >= this.level.ambulanceAt) {
      this.ambulanceSent = true;
      this.dispatchEmergency('ambulance');
    }
    this.checkEnd();
  }

  private eventSpawnMultiplier() {
    let m = 1;
    for (const e of this.activeEvents) {
      if (e.id === 'rushHour') m *= 1.75;
      if (e.id === 'surge') m *= 2.0;
      if (e.id === 'eventEnding') m *= 1.4;
    }
    return m;
  }

  private updateEfficiency(dt: number) {
    this.effTimer -= dt;
    if (this.effTimer > 0) return;
    this.effTimer = 0.5;
    const sim = this.world.sim;
    const avgWait = sim.averageActiveWait();
    const stopped = sim.stoppedFraction();
    this.recentCrashes = this.recentCrashes.filter((t) => this.time - t < 45);
    this.recentPedHits = this.recentPedHits.filter((t) => this.time - t < 45);
    const blocked = sim.incidents.filter((i) => !i.cleared).length;
    const wait = clamp(1 - (avgWait - 8) / 40, 0, 1);
    const flow = clamp(1 - Math.max(0, stopped - 0.35) / 0.5, 0, 1);
    const safety = clamp(1 - this.recentCrashes.length * 0.22 - this.recentPedHits.length * 0.3 - blocked * 0.1, 0, 1);
    const backlog = clamp(1 - sim.backlog / 14, 0, 1);
    this.effParts = { wait, flow, safety, backlog };
    const target = 100 * (0.35 * wait + 0.3 * flow + 0.2 * safety + 0.15 * backlog);
    this.efficiency += (target - this.efficiency) * 0.35;
    this.effAccum += this.efficiency;
    this.effSamples++;
    // explain the biggest drag
    const parts: [number, string][] = [
      [wait * 0.35, avgWait > 30 ? t('Drivers waiting {n} s on average', { n: Math.round(avgWait) }) : tk('Long waits at red lights')],
      [flow * 0.3, tk('Traffic is backing up')],
      [safety * 0.2, blocked ? tk('Accident blocking the road') : tk('Recent crashes')],
      [backlog * 0.15, tk('Cars queuing to enter the city')],
    ];
    const maxW = [0.35, 0.3, 0.2, 0.15];
    let worst = -1, worstLoss = 0.04;
    parts.forEach(([v], i) => { const loss = maxW[i] - v; if (loss > worstLoss) { worstLoss = loss; worst = i; } });
    this.effReason = this.efficiency < 88 && worst >= 0 ? parts[worst][1] : this.efficiency >= 92 ? tk('Smooth flow') : '';
    if (this.mode === 'career' && this.efficiency < 12) this.lowEffTime += 0.5; else this.lowEffTime = Math.max(0, this.lowEffTime - 1);
  }

  get averageEfficiency() { return this.effSamples ? this.effAccum / this.effSamples : this.efficiency; }
  get avgWait() { return this.delivered ? this.waitSum / this.delivered : 0; }

  /** Emergency pre-emption: a siren approaching a signal requests the phase for its approach. */
  private updatePreemption() {
    const auto = this.has('emergencyPriority');
    const want = new Map<SignalController, number>();
    for (const v of this.world.sim.vehicles) {
      if (!v.siren || v.state !== 'drive') continue;
      // look ahead along the route for the next signal-controlled conn
      let dist = v.edge.length - v.s;
      for (let i = v.ri + 1; i < v.route.length && dist < 70; i++) {
        const e = v.route[i];
        if (e.kind === 'conn' && e.head && e.junction?.signal) {
          const ctrl = e.junction.signal;
          const idx = ctrl.phases.findIndex((p) => p.includes(e.head!));
          if (idx >= 0 && !want.has(ctrl)) want.set(ctrl, idx);
          break;
        }
        dist += e.length;
      }
    }
    for (const c of this.world.signals) {
      if (c.independent) continue;
      const idx = want.get(c);
      c.preempt = auto && idx !== undefined ? idx : -1;
    }
  }

  // ------------------------------------------------------------------ events
  private updateEvents() {
    this.updateEventEnds();
    if (!this.level.events.length || this.tutorialActive) return;
    if (this.pendingEvent && this.time >= this.pendingEvent.at) {
      this.startEvent(this.pendingEvent.id);
      this.pendingEvent = null;
    }
    if (!this.pendingEvent && this.time >= this.nextEventAt) {
      const id = this.rng.pick(this.level.events);
      const info = EVENT_INFO[id];
      const [a, b] = this.level.eventEvery;
      this.nextEventAt = this.time + this.rng.range(a, b);
      if (info.warn) {
        this.hooks.toast(t(info.warn), 'warn', '⚠');
        this.hooks.sound('warning');
        this.pendingEvent = { id, at: this.time + (info.major ? 5 : 3) };
      } else this.startEvent(id);
    }
  }

  private updateEventEnds() {
    for (const e of this.activeEvents) {
      if (this.time >= e.until) this.endEvent(e);
    }
    this.activeEvents = this.activeEvents.filter((e) => this.time < e.until);
  }

  /** Starts an event now (also used by sandbox buttons). */
  startEvent(id: EventId) {
    const info = EVENT_INFO[id];
    const sim = this.world.sim;
    const add = (dur: number, data?: Record<string, unknown>) => this.activeEvents.push({ id, until: this.time + dur, data });
    switch (id) {
      case 'rushHour': add(40); break;
      case 'surge': add(28); break;
      case 'eventEnding': {
        const edges = [...this.world.net.junctions.values()].filter((j) => j.kind === 'edge' && !j.def.noSpawn);
        const src = this.rng.pick(edges);
        sim.spawnBias = src;
        sim.spawnBiasStrength = 0.6;
        add(35, { src });
        this.hooks.toast(`${t(info.title)} ${t('Crowds leaving from {place}', { place: src.name })}`, 'event', info.icon);
        return;
      }
      case 'rain': {
        sim.cfg.rain = 0.8;
        this.world.peds.rain = 0.8;
        this.hooks.setRain(0.8);
        add(55);
        break;
      }
      case 'malfunction': {
        const cands = this.world.signals.filter((c) => !c.malfunction && c.junction.kind === 'signal');
        if (!cands.length) return;
        const ctrl = this.rng.pick(cands);
        ctrl.setMalfunction(true);
        add(28, { ctrl });
        this.hooks.toast(t('Signal malfunction! Tap the flashing light to send a technician'), 'event', info.icon);
        this.hooks.sound('warning');
        return;
      }
      case 'breakdown': sim.triggerBreakdown(); return;
      case 'emergency': this.dispatchEmergency(this.rng.pick(['ambulance', 'police', 'firetruck'] as VehicleKind[])); return;
      case 'roadworks': {
        const lanes = this.world.net.lanes.filter((l) => l.length > 40 && l.to?.kind !== 'edge' && l.from?.kind !== 'edge' && l.nLanes >= 1 && !l.ring);
        const pool = lanes.length ? lanes : this.world.net.lanes.filter((l) => l.length > 40 && !l.ring);
        if (!pool.length) return;
        const lane = this.rng.pick(pool);
        const p = { x: 0, z: 0, h: 0 };
        lane.sample(lane.length * 0.5, p);
        const id = ++this.roadworkId;
        sim.extraBlockers.push({ x: p.x, z: p.z, r: 1.8, id });
        this.hooks.roadworks(p.x, p.z, true, id);
        add(45, { id, x: p.x, z: p.z });
        break;
      }
      case 'ducks': {
        // a duck family crosses a road: a moving blocker the cars must wait for
        const lanes = this.world.net.lanes.filter((l) => l.length > 30 && l.road && !l.road.def.noSidewalk);
        if (!lanes.length) return;
        const lane = this.rng.pick(lanes);
        const p = { x: 0, z: 0, h: 0 };
        lane.sample(lane.length * 0.55, p);
        const road = lane.road!;
        const rx = -Math.cos(p.h), rz = Math.sin(p.h);
        const half = road.halfWidth + 2;
        const id = ++this.roadworkId;
        add(14, { id, sx: p.x - rx * half, sz: p.z - rz * half, ex: p.x + rx * (half + road.halfWidth * (road.def.oneWay ? 0 : 1)), ez: p.z + rz * (half + road.halfWidth), h: Math.atan2(rx, rz) });
        sim.extraBlockers.push({ x: p.x, z: p.z, r: 0.1, id });
        break;
      }
    }
    this.hooks.toast(t(info.title), 'event', info.icon);
  }

  private endEvent(e: ActiveEvent) {
    const sim = this.world.sim;
    switch (e.id) {
      case 'rain':
        if (!this.activeEvents.some((o) => o !== e && o.id === 'rain' && o.until > this.time)) {
          sim.cfg.rain = this.mode === 'sandbox' && this.sandbox.weather === 'rain' ? 0.8 : 0;
          this.world.peds.rain = sim.cfg.rain;
          this.hooks.setRain(sim.cfg.rain);
        }
        break;
      case 'eventEnding': sim.spawnBias = null; sim.spawnBiasStrength = 0; break;
      case 'malfunction': {
        const ctrl = e.data?.ctrl as SignalController | undefined;
        ctrl?.setMalfunction(false);
        this.hooks.toast(t('Signal back online'), 'good', '✅');
        break;
      }
      case 'roadworks': {
        const id = e.data?.id as number;
        sim.extraBlockers = sim.extraBlockers.filter((b) => b.id !== id);
        this.hooks.roadworks(e.data?.x as number, e.data?.z as number, false, id);
        this.hooks.toast(t('Roadworks finished'), 'good', '🚧');
        break;
      }
      case 'ducks': {
        const id = e.data?.id as number;
        sim.extraBlockers = sim.extraBlockers.filter((b) => b.id !== id);
        this.hooks.ducks([]);
        break;
      }
    }
  }

  /** Per-frame visual updates for moving event props (ducks). */
  frame() {
    const duck = this.activeEvents.find((e) => e.id === 'ducks');
    if (!duck || !duck.data) return;
    const d = duck.data as { id: number; sx: number; sz: number; ex: number; ez: number; h: number };
    const total = duck.until - (duck.until - 14);
    const t = clamp((this.time - (duck.until - 14)) / (total * 0.85), 0, 1);
    const list: { x: number; z: number; h: number }[] = [];
    for (let k = 0; k < 5; k++) {
      const tk = clamp(t - k * 0.035, 0, 1);
      list.push({ x: d.sx + (d.ex - d.sx) * tk, z: d.sz + (d.ez - d.sz) * tk, h: d.h });
    }
    this.hooks.ducks(t >= 1 ? [] : list);
    const lead = list[0];
    const b = this.world.sim.extraBlockers.find((x) => x.id === d.id);
    if (b) { b.x = lead.x; b.z = lead.z; b.r = t > 0 && t < 1 ? 2.2 : 0.1; }
  }

  dispatchEmergency(kind: VehicleKind): Vehicle | null {
    const sim = this.world.sim;
    let v: Vehicle | null = null;
    for (let i = 0; i < 6 && !v; i++) v = sim.spawnVehicle({ kind, force: i > 3 });
    if (!v) return null;
    v.deadline = sim.time + v.ideal * 1.7 + 14;
    this.emergencyTracked.add(v.id);
    const label = t(kind === 'ambulance' ? tk('Ambulance') : kind === 'police' ? tk('Police') : tk('Fire truck'));
    this.hooks.toast(t('{vehicle} en route to {place} — clear the way!', { vehicle: label, place: v.dest.name }), 'event', '🚨');
    return v;
  }

  private updateEmergencyDispatch() {
    if (this.time >= this.emergencyNext) {
      this.emergencyNext = this.time + this.rng.range(17, 24);
      this.dispatchEmergency(this.rng.pick(['ambulance', 'police', 'firetruck', 'ambulance'] as VehicleKind[]));
    }
  }

  // ------------------------------------------------------------------ objectives
  objectiveStatus(): ObjectiveStatus[] {
    const out: ObjectiveStatus[] = [];
    if (this.mode === 'career') {
      out.push({ label: t('Deliver {n} vehicles', { n: this.goal }), value: `${Math.min(this.delivered, this.goal)}/${this.goal}`, met: this.delivered >= this.goal, failed: false });
      for (const o of this.level.stars) out.push(this.evalObjective(o));
    } else if (this.mode === 'emergency') {
      out.push({ label: t('Emergency vehicles on time'), value: `${this.emergencyOnTime}/${this.goal}`, met: this.emergencyOnTime >= this.goal, failed: false });
      out.push({ label: t('Late arrivals (max 2)'), value: `${this.emergencyLate}`, met: this.emergencyLate === 0, failed: this.emergencyLate >= 3 });
    } else if (this.mode === 'chaos') {
      out.push({ label: t('Cause mayhem — combos score big'), value: `${this.score}`, met: false, failed: false });
      out.push({ label: t('Best combo'), value: `×${this.bestCombo}`, met: this.bestCombo >= 3, failed: false });
    }
    return out;
  }

  private evalObjective(o: Objective): ObjectiveStatus {
    const sim = this.world.sim;
    switch (o.kind) {
      case 'accidentsMax': return { label: o.value === 0 ? t('No accidents') : t('Accidents: max {n}', { n: o.value }), value: `${sim.accidents}`, met: sim.accidents <= o.value, failed: sim.accidents > o.value };
      case 'avgWaitMax': return { label: t('Average wait under {n} s', { n: o.value }), value: `${Math.round(this.avgWait)} s`, met: this.delivered > 0 && this.avgWait <= o.value, failed: false };
      case 'efficiencyMin': return { label: t('Average efficiency {n}%+', { n: o.value }), value: `${Math.round(this.averageEfficiency)}%`, met: this.averageEfficiency >= o.value, failed: false };
      case 'closeCallsMax': {
        const n = this.world.peds.closeCalls + this.pedHits * 2;
        return { label: o.value === 0 ? t('No pedestrian close calls') : t('Pedestrian close calls: max {n}', { n: o.value }), value: `${n}`, met: n <= o.value, failed: n > o.value };
      }
      case 'emergencyOnTime': return { label: t('Ambulance arrives on time'), value: `${this.emergencyOnTime}`, met: this.emergencyOnTime >= o.value, failed: this.emergencyLate > 0 && this.emergencyOnTime < o.value };
      case 'deliver': return { label: t('Deliver {n}', { n: o.value }), value: `${this.delivered}`, met: this.delivered >= o.value, failed: false };
    }
  }

  get timeLeft() { return Math.max(0, this.duration - this.time); }

  private checkEnd() {
    if (this.ended) return;
    if (this.mode === 'career') {
      if (this.delivered >= this.goal && this.time > 5) {
        // keep going a moment for the ambulance objective if it is still en route
        const pendingAmb = this.level.stars.some((s) => s.kind === 'emergencyOnTime') && this.emergencyOnTime === 0 && this.emergencyLate === 0 && this.timeLeft > 0 && [...this.emergencyTracked].some((id) => this.world.sim.vehicles.some((v) => v.id === id));
        if (!pendingAmb) this.finish(true, t('Objective complete!'));
        return;
      }
      if (this.lowEffTime > 25) { this.finish(false, t('Gridlock! The city ground to a halt.')); return; }
      if (this.time >= this.duration) this.finish(false, t("Time's up — {done}/{goal} delivered.", { done: this.delivered, goal: this.goal }));
    } else if (this.mode === 'chaos') {
      if (this.time >= this.duration) this.finish(true, t('Mayhem complete!'));
    } else if (this.mode === 'emergency') {
      if (this.emergencyOnTime >= this.goal) this.finish(true, t('Every call answered!'));
      else if (this.time >= this.duration) this.finish(this.emergencyOnTime >= 3, t(this.emergencyOnTime >= 3 ? tk('Shift over.') : tk('Too few emergencies handled.')));
    }
  }

  finish(passed: boolean, reason: string) {
    if (this.ended) return;
    this.ended = true;
    const sim = this.world.sim;
    let starFlags: boolean[] = [];
    let stars = 0;
    if (this.mode === 'career') {
      starFlags = [passed, ...this.level.stars.map((o) => passed && this.evalObjective(o).met)];
      stars = starFlags.filter(Boolean).length;
      if (passed) {
        const bonus = Math.round(40 + this.level.id * 15 + stars * 20);
        this.money += bonus;
        this.score += stars * 100 + Math.round(this.averageEfficiency * 2);
      }
    } else if (this.mode === 'emergency') {
      starFlags = [this.emergencyOnTime >= 3, this.emergencyOnTime >= 5, this.emergencyOnTime >= this.goal && this.emergencyLate === 0];
      stars = starFlags.filter(Boolean).length;
    } else if (this.mode === 'chaos') {
      starFlags = [this.score >= 1500, this.score >= 4000, this.score >= 8000];
      stars = starFlags.filter(Boolean).length;
      this.money += Math.round(this.score / 100);
    }
    let best = 0, newBest = false;
    if (this.mode === 'career') {
      best = this.save.levels[this.level.id]?.bestScore ?? 0;
      newBest = passed && this.score > best;
    } else if (this.mode === 'chaos') { best = this.save.chaosBest; newBest = this.score > best; }
    else if (this.mode === 'emergency') { best = this.save.emergencyBest; newBest = this.score > best; }
    this.result = {
      mode: this.mode, levelId: this.level.id, passed, stars, starFlags, delivered: this.delivered, goal: this.goal,
      avgWait: this.avgWait, accidents: sim.accidents, efficiency: this.averageEfficiency, money: this.money, score: this.score,
      closeCalls: this.world.peds.closeCalls, pedHits: this.pedHits, emergencyOnTime: this.emergencyOnTime, emergencyLate: this.emergencyLate,
      reason, newBest, bestScore: Math.max(best, this.score), time: this.time,
    };
  }

  /** Junctions sorted by how urgently they need attention (for hints). */
  hottestHead(): SignalHead | null {
    let best: SignalHead | null = null, score = 0;
    for (const c of this.world.signals) for (const h of c.heads) {
      if (h.state === 'green') continue;
      const s = h.queue * 2 + h.maxWait / 4;
      if (s > score) { score = s; best = h; }
    }
    return best;
  }

  junctionOf(head: SignalHead): Junction { return head.junction; }

  dispose() {
    for (const off of this.offs) off();
    this.offs = [];
  }
}
