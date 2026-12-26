import { CHUNK, MOUNTAIN_LENGTH, MOUNTAINS, PHYS, PROPS, RIDER_PERK, SEA_RUNOUT, UPG, ZONES } from './config.ts';
import type { PropId, RiderId, UpgradeId } from './config.ts';
import { halfWidthAt, zoneBlend, zoneIndexAt } from './terrain.ts';
import { clamp } from './rng.ts';
import { generateChunk } from './worldgen.ts';
import type { Ent } from './worldgen.ts';

export interface RunConfig {
  mountain: number;
  levels: Record<UpgradeId, number>;
  rider: RiderId;
  seed: number;
  tutorial: boolean;
  /** Extra starting size share from the offline snowfall. */
  freshPowder: number;
}

export interface RunInput {
  /** World x the player points at, or null when steering by keys. */
  targetX: number | null;
  /** -1..1 key steering. */
  dir: number;
  surge: boolean;
}

export type RunEvent =
  | { t: 'eat'; e: Ent; coins: number; big: boolean; combo: number }
  | { t: 'drift'; e: Ent; gain: number }
  | { t: 'bonk'; e: Ent; loss: number }
  | { t: 'wall'; e: Ent; smashed: boolean; coins: number; need: number; had: number; loss: number }
  | { t: 'zone'; zone: number }
  | { t: 'surge' }
  | { t: 'surgeReady' }
  | { t: 'surgeEnd' }
  | { t: 'freeze' }
  | { t: 'tnt'; e: Ent }
  | { t: 'comboEnd'; combo: number }
  | { t: 'splash' }
  | { t: 'end'; reason: EndReason };

export type EndReason = 'melt' | 'wall' | 'crash' | 'clear';

export interface RunStats {
  coins: number;
  dist: number;
  maxSize: number;
  maxCombo: number;
  eaten: Partial<Record<PropId, number>>;
  eatenTotal: number;
  walls: number;
  wallsNoSurge: number;
  bonks: number;
  surges: number;
  bigBites: number;
  time: number;
  cleanDist: number;
}

/** Undersized at a wall: a near miss costs about half your snow, anything under 65% is the end. */
export function wallLoss(ratio: number, bonkMul: number): number {
  if (ratio < 0.65) return 1;
  return clamp(0.42 + 1.55 * (1 - ratio), 0.42, 0.97) * (0.5 + 0.5 * bonkMul);
}

export class RunSim {
  readonly cfg: RunConfig;
  readonly scale: number;
  x = 0;
  d = 0;
  vx = 0;
  speed = 5;
  mass: number;
  prevX = 0;
  prevD = 0;
  surgeMeter = 0;
  surgeLeft = 0;
  freezeLeft = 0;
  slow = 1;
  combo = 0;
  comboLeft = 0;
  invuln = 0;
  over = false;
  reason: EndReason = 'melt';
  zone = 0;
  splashed = false;
  events: RunEvent[] = [];
  ents: Ent[] = [];
  readonly stats: RunStats = {
    coins: 0, dist: 0, maxSize: 0, maxCombo: 0, eaten: {}, eatenTotal: 0, walls: 0, wallsNoSurge: 0, bonks: 0, surges: 0, bigBites: 0, time: 0, cleanDist: 0,
  };
  private chunkTo = 0;
  private lastHit: EndReason = 'melt';
  private lastHitAt = -99;
  private readonly bite: number;
  private readonly meltMul: number;
  private readonly driftMul: number;
  private readonly speedMul: number;
  private readonly coinMul: number;
  private readonly surgeMul: number;
  private readonly surgeDur: number;
  private readonly reachMul: number;
  private readonly bonkMul: number;

  constructor(cfg: RunConfig) {
    this.cfg = cfg;
    const l = cfg.levels;
    const m = MOUNTAINS[cfg.mountain];
    this.scale = m.scale;
    const start = (UPG.startSize(l.pack) * RIDER_PERK.start(cfg.rider) * (1 + cfg.freshPowder)) / m.scale;
    this.mass = Math.max(1.6, Math.min(start, 40)) ** 2;
    this.bite = UPG.bite(l.jaws) * RIDER_PERK.bite(cfg.rider);
    this.meltMul = UPG.melt(l.freeze) * RIDER_PERK.melt(cfg.rider) * m.heat;
    this.driftMul = UPG.drift(l.fluff) * RIDER_PERK.drift(cfg.rider);
    this.speedMul = UPG.speed(l.gravity);
    this.coinMul = UPG.coins(l.greed) * RIDER_PERK.coins(cfg.rider) * m.coinMult;
    this.surgeMul = UPG.surgeCharge(l.surge) * RIDER_PERK.surge(cfg.rider);
    this.surgeDur = UPG.surgeTime(l.surge);
    this.reachMul = UPG.reach(l.reach);
    this.bonkMul = UPG.bonk(l.core) * RIDER_PERK.bonk(cfg.rider);
    this.stats.maxSize = this.size;
    this.populate();
  }

  /** Visual size: what the radius and prop requirements use. */
  get vs(): number { return Math.sqrt(Math.max(this.mass, 0)); }
  /** Size shown to the player (scaled per mountain). */
  get size(): number { return this.vs * this.scale; }
  get radius(): number { return PHYS.radius(Math.min(this.vs, 44)); }
  get surging(): boolean { return this.surgeLeft > 0; }
  /** Biggest requirement we can swallow right now. */
  get biteSize(): number { return this.vs * this.bite * (this.surgeLeft > 0 ? PHYS.surgeBite : 1); }
  get comboMult(): number { return 1 + Math.min(this.combo, PHYS.comboMax) * PHYS.comboStep; }
  get temp(): number { return Math.round(zoneBlend(this.d, (i) => ZONES[i].temp, 140)); }

  private populate(): void {
    const ahead = 210 + this.vs * 9;
    const need = Math.ceil((this.d + ahead) / CHUNK);
    while (this.chunkTo < need) {
      for (const e of generateChunk(this.chunkTo, { seed: this.cfg.seed, tutorial: this.cfg.tutorial, foodMass: PHYS.foodMass })) this.ents.push(e);
      this.chunkTo += 1;
    }
  }

  step(dt: number, input: RunInput): void {
    if (this.over) return;
    const s = this.stats;
    s.time += dt;
    this.prevX = this.x;
    this.prevD = this.d;
    const vs = this.vs;
    const R = this.radius;

    // --- surge
    if (input.surge && this.surgeMeter >= 1 && this.surgeLeft <= 0) {
      this.surgeLeft = this.surgeDur;
      this.surgeMeter = 0;
      s.surges += 1;
      this.events.push({ t: 'surge' });
    }
    if (this.surgeLeft > 0) {
      this.surgeLeft -= dt;
      if (this.surgeLeft <= 0) this.events.push({ t: 'surgeEnd' });
    }

    // --- forward motion
    this.slow += (1 - this.slow) * (1 - Math.exp(-dt * 1.9));
    const target = (PHYS.baseSpeed + PHYS.speedPerSize * Math.min(vs, 44)) * this.speedMul * (this.surgeLeft > 0 ? PHYS.surgeSpeed : 1) * this.slow;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt * (this.surgeLeft > 0 ? 6 : 2.2)));
    this.d += this.speed * dt;

    // --- steering
    const vMax = (13 + this.speed * 0.42) * PHYS.lateral;
    let want: number;
    if (input.targetX !== null) want = clamp((input.targetX - this.x) * 5.5, -vMax, vMax);
    else want = clamp(input.dir, -1, 1) * vMax;
    this.vx += (want - this.vx) * (1 - Math.exp(-dt * 11));
    this.x += this.vx * dt;
    const lim = halfWidthAt(this.d) - R * 0.55;
    if (this.x > lim) { this.x = lim; this.vx = Math.min(this.vx, 0); }
    if (this.x < -lim) { this.x = -lim; this.vx = Math.max(this.vx, 0); }

    // --- melting
    const z = ZONES[zoneIndexAt(this.d)];
    if (this.freezeLeft > 0) this.freezeLeft -= dt;
    else if (!this.splashed) {
      const heavy = vs > 38 ? 1 + (vs - 38) * 0.35 : 1;
      this.mass -= (z.meltFlat + z.meltRate * this.mass * heavy) * this.meltMul * dt * (s.time < 1.5 ? 0.3 : 1) * (this.cfg.tutorial ? clamp(0.35 + (this.d - 220) / 380, 0.35, 1) : 1);
    }

    this.moveEnts(dt);
    this.collide(R);
    this.populate();

    // --- combo
    if (this.comboLeft > 0) {
      this.comboLeft -= dt;
      if (this.comboLeft <= 0) {
        if (this.combo >= 8) this.events.push({ t: 'comboEnd', combo: this.combo });
        this.combo = 0;
      }
    }
    if (this.invuln > 0) this.invuln -= dt;

    // --- bookkeeping
    const zi = zoneIndexAt(this.d);
    if (zi !== this.zone) {
      this.zone = zi;
      this.events.push({ t: 'zone', zone: zi });
    }
    s.dist = Math.min(this.d, MOUNTAIN_LENGTH);
    if (s.bonks === 0) s.cleanDist = s.dist;
    if (this.size > s.maxSize) s.maxSize = this.size;

    if (this.d > MOUNTAIN_LENGTH + 30 && !this.splashed) {
      this.splashed = true;
      this.events.push({ t: 'splash' });
    }
    if (this.d > MOUNTAIN_LENGTH + SEA_RUNOUT * 0.72) this.finish('clear');
    else if (this.mass < PHYS.minMass && !this.splashed) this.finish(s.time - this.lastHitAt < 0.8 ? this.lastHit : 'melt');

    // Drop what is far behind.
    if (this.ents.length > 0 && (Math.floor(s.time * 60) & 31) === 0) {
      const cut = this.d - 60 - R * 3;
      this.ents = this.ents.filter((e) => e.d > cut);
    }
  }

  revive(): void {
    this.over = false;
    this.mass = Math.max(this.mass, (Math.max(this.stats.maxSize / this.scale, 3) * 0.62) ** 2);
    this.invuln = 3;
    this.freezeLeft = 3;
    this.surgeMeter = 1;
    this.slow = 0.5;
    this.events.push({ t: 'surgeReady' });
  }

  finish(reason: EndReason): void {
    if (this.over) return;
    this.over = true;
    this.reason = reason;
    this.events.push({ t: 'end', reason });
  }

  private moveEnts(dt: number): void {
    const near = this.d + 170;
    for (const e of this.ents) {
      if (e.state === 1 || e.d > near) continue;
      const mv = PROPS[e.type] as { move?: string };
      if (!mv.move) continue;
      e.t += dt;
      const w = halfWidthAt(e.d);
      switch (mv.move) {
        case 'ski': {
          const gap = e.d - this.d;
          const flee = e.type === 'golden' && gap < 46 && e.t < 40;
          if (flee && !e.awake) { e.awake = true; e.t = 0; }
          const v = e.type === 'golden' ? (e.awake && e.t < 6 ? this.speed * 0.82 : 7) : e.vd;
          e.d += v * dt;
          e.vx = Math.sin(e.t * (e.type === 'golden' ? 2.3 : 1.5)) * (e.type === 'golden' ? 9 : 5);
          e.x = clamp(e.x + e.vx * dt, -w + 2, w - 2);
          break;
        }
        case 'hop': {
          const gap = e.d - this.d;
          if (gap < 34 && gap > -4) {
            const dir = Math.sign(e.x - this.x) || 1;
            e.vx = dir * 5.5;
            e.x = clamp(e.x + e.vx * dt, -w + 1, w - 1);
          } else e.vx = 0;
          break;
        }
        case 'flee': {
          const gap = e.d - this.d;
          if (gap < 40) {
            e.vx = (Math.sign(e.x - this.x) || 1) * 3.4;
            e.x = clamp(e.x + e.vx * dt, -w + 1, w - 1);
            e.d += 2.2 * dt;
          }
          break;
        }
        case 'drive': {
          e.x += e.vx * dt;
          if (e.x > w + 14) e.x = -w - 14;
          else if (e.x < -w - 14) e.x = w + 14;
          break;
        }
        case 'train': {
          if (!e.awake && e.d - this.d < 120 + this.speed) e.awake = true;
          if (e.awake) e.x += e.vx * dt;
          break;
        }
      }
    }
  }

  private collide(R: number): void {
    const a = R * 1.12 * this.reachMul;
    const b = R * 0.8;
    const dMin = this.d - b - 8;
    const dMax = this.d + b + 10;
    for (const e of this.ents) {
      if (e.state === 1 || e.d < dMin || e.d > dMax) continue;
      if (e.type === 'wall') {
        if (e.state === 0 && this.d + b * 0.7 >= e.d) this.hitWall(e);
        continue;
      }
      const dx = Math.abs(e.x - this.x);
      const dd = Math.abs(e.d - this.d);
      const canEat = e.req <= this.biteSize;
      // Forgiving: food is grabbed at the edge, obstacles need a real overlap.
      const pad = canEat ? 1 : 0.62;
      const ex = a + e.rad * pad - (canEat ? 0 : a * 0.18);
      const ed = b + e.rad * pad;
      if ((dx / ex) ** 2 + (dd / ed) ** 2 > 1) continue;
      if (canEat) this.eat(e, false);
      else if (e.state === 0) this.bonk(e);
    }
  }

  private addCombo(n: number): void {
    this.combo += n;
    this.comboLeft = PHYS.comboWindow;
    if (this.combo > this.stats.maxCombo) this.stats.maxCombo = Math.floor(this.combo);
  }

  private charge(v: number): void {
    if (this.surgeLeft > 0 || this.surgeMeter >= 1) return;
    this.surgeMeter += v * this.surgeMul;
    if (this.surgeMeter >= 1) {
      this.surgeMeter = 1;
      this.events.push({ t: 'surgeReady' });
    }
  }

  private eat(e: Ent, forced: boolean): void {
    const s = this.stats;
    e.state = 1;
    if (e.type === 'drift' || e.type === 'cornice') {
      const gain = e.mass * this.driftMul;
      this.mass += gain;
      this.comboLeft = Math.max(this.comboLeft, PHYS.comboWindow * 0.7);
      this.charge(e.type === 'cornice' ? 0.12 : 0.018);
      this.events.push({ t: 'drift', e, gain });
      return;
    }
    if (e.type === 'freeze') {
      this.freezeLeft = PHYS.freezeTime;
      this.events.push({ t: 'freeze' });
      return;
    }
    if (e.type === 'tnt') {
      this.events.push({ t: 'tnt', e });
      const range = 24 + this.radius * 2.2;
      for (const o of this.ents) {
        if (o.state === 1 || o.type === 'wall' || o.type === 'tnt' || o.type === 'freeze') continue;
        if (Math.hypot(o.x - e.x, o.d - e.d) < range && o.d > this.d - 4) this.eat(o, true);
      }
      return;
    }
    this.addCombo(1);
    const big = !forced && e.req > this.vs * this.bite * 0.8 && e.req >= 4;
    if (big) s.bigBites += 1;
    const coins = e.coins * this.coinMul * this.comboMult * (e.type === 'golden' ? 1 + this.zone * 2.4 : 1);
    s.coins += coins;
    s.eaten[e.type] = (s.eaten[e.type] ?? 0) + 1;
    s.eatenTotal += 1;
    this.mass += e.mass;
    const rel = e.req / Math.max(this.vs, 1);
    this.charge(0.012 + 0.03 * Math.min(rel, 1.3));
    this.events.push({ t: 'eat', e, coins, big, combo: this.combo });
  }

  private bonk(e: Ent): void {
    e.state = 2;
    if (this.invuln > 0 || this.splashed) return;
    const gap = e.req / Math.max(this.biteSize, 0.5);
    const loss = clamp(PHYS.bonkLoss * (0.55 + 0.45 * gap), 0.08, 0.34) * this.bonkMul;
    this.mass *= 1 - loss;
    this.slow = Math.min(this.slow, 0.5);
    this.speed *= 0.62;
    this.invuln = 0.35;
    this.stats.bonks += 1;
    this.combo = 0;
    this.comboLeft = 0;
    this.lastHit = 'crash';
    this.lastHitAt = this.stats.time;
    this.events.push({ t: 'bonk', e, loss });
  }

  private hitWall(e: Ent): void {
    const need = e.req * this.scale;
    const had = this.biteSize * this.scale;
    if (this.biteSize >= e.req) {
      e.state = 1;
      const coins = e.coins * this.coinMul * this.comboMult;
      this.stats.coins += coins;
      this.stats.walls += 1;
      if (this.surgeLeft <= 0) this.stats.wallsNoSurge += 1;
      this.mass += e.req * e.req * 0.09;
      this.addCombo(3);
      this.events.push({ t: 'wall', e, smashed: true, coins, need, had, loss: 0 });
    } else {
      e.state = 2;
      const loss = this.invuln > 0 ? 0 : wallLoss(this.biteSize / e.req, this.bonkMul);
      this.mass *= 1 - loss;
      this.slow = 0.25;
      this.speed *= 0.3;
      this.stats.bonks += 1;
      this.combo = 0;
      this.lastHit = 'wall';
      this.lastHitAt = this.stats.time;
      this.events.push({ t: 'wall', e, smashed: false, coins: 0, need, had, loss });
    }
  }
}
