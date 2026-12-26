import { MOUNTAIN_LENGTH, MOUNTAINS, PROPS, RIDERS, SNACKS, UPGRADES, ZONES, ZONE_START, propName, upgradeCost } from './config.ts';
import type { Kind, PropId, RiderId, UpgradeId } from './config.ts';
import type { RunStats } from './run.ts';

export interface MissionState { id: number; have: number }

export interface Save {
  v: 1;
  coins: number;
  lifetimeCoins: number;
  levels: Record<UpgradeId, number>;
  mountain: number;
  /** Highest mountain unlocked. */
  unlocked: number;
  cleared: number[];
  best: number[];
  bestSize: number;
  bestCombo: number;
  bestRunCoins: number;
  runs: number;
  /** Snack Book: "<mountain>:<prop>" -> times eaten. */
  snacks: Record<string, number>;
  riders: RiderId[];
  rider: RiderId;
  missions: MissionState[];
  missionNext: number;
  missionsDone: number;
  lastSeen: number;
  dailyDay: number;
  dailyStreak: number;
  wallsBroken: number[];
  tutorialDone: boolean;
  surgeTaught: boolean;
  settings: { music: boolean; sfx: boolean; shake: boolean };
}

export function newSave(now = 0): Save {
  const levels = Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as Record<UpgradeId, number>;
  const s: Save = {
    v: 1, coins: 0, lifetimeCoins: 0, levels, mountain: 0, unlocked: 0, cleared: [0, 0, 0], best: [0, 0, 0], bestSize: 0, bestCombo: 0, bestRunCoins: 0, runs: 0,
    snacks: {}, riders: ['yeti'], rider: 'yeti', missions: [], missionNext: 0, missionsDone: 0, lastSeen: now, dailyDay: 0, dailyStreak: 0, wallsBroken: [0, 0, 0],
    tutorialDone: false, surgeTaught: false, settings: { music: true, sfx: true, shake: true },
  };
  fillMissions(s);
  return s;
}

/** Merge an untrusted/older save into the current shape. */
export function loadSave(raw: string | null, now: number): Save {
  const base = newSave(now);
  if (!raw) return base;
  try {
    const o = JSON.parse(raw) as Partial<Save>;
    if (!o || typeof o !== 'object' || o.v !== 1) return base;
    const s: Save = { ...base, ...o, levels: { ...base.levels, ...o.levels }, settings: { ...base.settings, ...o.settings } };
    const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
    s.coins = num(s.coins, 0);
    for (const k of ['cleared', 'best', 'wallsBroken'] as const) s[k] = MOUNTAINS.map((_, i) => num(Array.isArray(s[k]) ? s[k][i] : 0, 0));
    s.runs = Math.floor(num(s.runs, 0));
    if (!s.snacks || typeof s.snacks !== 'object') s.snacks = {};
    for (const u of UPGRADES) s.levels[u.id] = Math.min(u.max, Math.floor(num(s.levels[u.id], 0)));
    s.unlocked = Math.min(MOUNTAINS.length - 1, Math.floor(num(s.unlocked, 0)));
    s.mountain = Math.min(s.unlocked, Math.floor(num(s.mountain, 0)));
    s.riders = Array.isArray(s.riders) ? s.riders.filter((r) => RIDERS.some((d) => d.id === r)) : ['yeti'];
    if (!s.riders.includes('yeti')) s.riders.unshift('yeti');
    if (!s.riders.includes(s.rider)) s.rider = 'yeti';
    s.missions = Array.isArray(s.missions) ? s.missions.filter((m) => m && MISSIONS[m.id]) : [];
    fillMissions(s);
    return s;
  } catch {
    return base;
  }
}

// ---------------------------------------------------------------------------
// Missions: a fixed ladder, three open at a time.
// ---------------------------------------------------------------------------
type Scope = 'run' | 'total';
export interface Mission {
  text: (style: number) => string;
  goal: number;
  scope: Scope;
  reward: number;
  read: (s: RunStats) => number;
}

const eatKind = (...kinds: Kind[]) => (s: RunStats): number =>
  (Object.keys(s.eaten) as PropId[]).reduce((n, id) => n + (kinds.includes(PROPS[id].kind) ? s.eaten[id]! : 0), 0);
const eat = (...ids: PropId[]) => (s: RunStats): number => ids.reduce((n, id) => n + (s.eaten[id] ?? 0), 0);
const nm = (id: PropId, st: number): string => propName(id, MOUNTAINS[st].key);
/** "Snowman" -> "Snowmen", "Fire Temple" -> "Fire Temples", "Church" -> "Churches". */
const many = (id: PropId, st: number): string => {
  const n = nm(id, st);
  return /man$/i.test(n) ? n.replace(/an$/i, 'en') : /(ch|sh|x|s)$/i.test(n) ? `${n}es` : `${n}s`;
};
const M = (text: Mission['text'], goal: number, scope: Scope, reward: number, read: Mission['read']): Mission => ({ text, goal, scope, reward, read });

export const MISSIONS: Mission[] = [
  M((s) => `Flatten 6 ${many('snowman', s)}`, 6, 'total', 30, eat('snowman')),
  M(() => 'Slide 350 m in one run', 350, 'run', 30, (s) => s.dist),
  M(() => 'Swallow 40 things in one run', 40, 'run', 40, (s) => s.eatenTotal),
  M(() => 'Smash the first wall', 1, 'run', 80, (s) => s.walls),
  M(() => 'Reach a x15 combo', 15, 'run', 60, (s) => s.maxCombo),
  M((s) => `Eat 12 ${many('pineM', s)}`, 12, 'total', 90, eat('pineM')),
  M(() => 'Reach size 8', 8, 'run', 110, (s) => s.maxSize),
  M(() => 'Use SURGE 3 times in one run', 3, 'run', 120, (s) => s.surges),
  M(() => 'Slide 1,100 m in one run', 1100, 'run', 180, (s) => s.dist),
  M(() => 'Scoop up 15 skiers', 15, 'total', 200, eat('skier', 'golden')),
  M((s) => `Eat 3 ${many('cabin', s)} in one run`, 3, 'run', 220, eat('cabin')),
  M(() => 'Reach a x35 combo', 35, 'run', 280, (s) => s.maxCombo),
  M(() => 'Smash 2 walls in one run', 2, 'run', 320, (s) => s.walls),
  M((s) => `Eat 8 ${many('chalet', s)}`, 8, 'total', 450, eat('chalet')),
  M(() => 'Slide 400 m without a crash', 400, 'run', 350, (s) => s.cleanDist),
  M(() => 'Reach size 14', 14, 'run', 600, (s) => s.maxSize),
  M(() => 'Swallow 12 vehicles in one run', 12, 'run', 800, eatKind('vehicle')),
  M(() => 'Smash 3 walls in one run', 3, 'run', 1000, (s) => s.walls),
  M((s) => `Eat 10 ${many('houseA', s)} in one run`, 10, 'run', 1400, eat('houseA')),
  M(() => 'Take 10 big bites in one run', 10, 'run', 1500, (s) => s.bigBites),
  M(() => 'Swallow 250 things in one run', 250, 'run', 2000, (s) => s.eatenTotal),
  M((s) => `Eat a ${nm('church', s)}`, 1, 'run', 2200, eat('church')),
  M(() => 'Reach size 22', 22, 'run', 3000, (s) => s.maxSize),
  M(() => 'Smash 4 walls in one run', 4, 'run', 4000, (s) => s.walls),
  M(() => 'Reach a x90 combo', 90, 'run', 4500, (s) => s.maxCombo),
  M(() => 'Eat 6 train cars', 6, 'total', 6000, eat('train')),
  M(() => 'Smash 2 walls without SURGE in one run', 2, 'run', 6000, (s) => s.wallsNoSurge),
  M((s) => `Eat 5 ${many('towerS', s)} in one run`, 5, 'run', 9000, eat('towerS')),
  M(() => 'Smash 5 walls in one run', 5, 'run', 12000, (s) => s.walls),
  M((s) => `Eat a ${nm('ferris', s)}`, 1, 'run', 15000, eat('ferris')),
  M(() => 'Reach the sea', MOUNTAIN_LENGTH, 'run', 25000, (s) => s.dist),
  M((s) => `Eat 3 ${many('towerL', s)} in one run`, 3, 'run', 30000, eat('towerL')),
  M(() => 'Swallow 500 things in one run', 500, 'run', 40000, (s) => s.eatenTotal),
  M(() => 'Catch 3 golden skiers', 3, 'total', 40000, eat('golden')),
  M(() => 'Reach size 45', 45, 'run', 60000, (s) => s.maxSize),
  M(() => 'Smash 3 walls without SURGE in one run', 3, 'run', 80000, (s) => s.wallsNoSurge),
  M(() => 'Swallow 80 vehicles', 80, 'total', 100000, eatKind('vehicle')),
  M(() => 'Reach a x180 combo', 180, 'run', 150000, (s) => s.maxCombo),
  M(() => 'Eat 150 buildings', 150, 'total', 250000, eatKind('building')),
  M(() => 'Reach size 65', 65, 'run', 400000, (s) => s.maxSize),
  M(() => 'Swallow 1,500 things', 1500, 'total', 600000, (s) => s.eatenTotal),
  M(() => 'Reach size 85', 85, 'run', 1000000, (s) => s.maxSize),
];

export function fillMissions(s: Save): void {
  while (s.missions.length < 3 && s.missionNext < MISSIONS.length) {
    s.missions.push({ id: s.missionNext, have: 0 });
    s.missionNext += 1;
  }
}

export const missionProgress = (m: MissionState, live?: RunStats): number => {
  const def = MISSIONS[m.id];
  const now = live ? def.read(live) : 0;
  return Math.min(def.goal, def.scope === 'total' ? m.have + now : Math.max(m.have, now));
};

export interface RunResult {
  coins: number;
  missionCoins: number;
  doneMissions: { text: string; reward: number }[];
  newSnacks: PropId[];
  snackCoins: number;
  /** Paid once, after the very first slide, so everyone meets the shop with money. */
  firstBonus: number;
  record: boolean;
  unlockedMountain: number | null;
  newRiders: RiderId[];
  nextWall: { zone: number; need: number } | null;
}

export const FIRST_BONUS = 65;
export const payTotal = (r: RunResult): number => r.coins + r.missionCoins + r.snackCoins + r.firstBonus;
export const snackKey = (mountain: number, id: PropId): string => `${mountain}:${id}`;
export const snackCount = (s: Save): number => Object.keys(s.snacks).length;
export const SNACK_TOTAL = SNACKS.length * MOUNTAINS.length;
export const snackReward = (mountain: number, id: PropId): number => Math.round((4 + PROPS[id].coins * 0.6) * MOUNTAINS[mountain].coinMult);

/** Bank a finished run. The only place run stats become permanent progress. */
export function applyRun(s: Save, stats: RunStats, cleared: boolean): RunResult {
  const m = s.mountain;
  const res: RunResult = { coins: Math.round(stats.coins), missionCoins: 0, doneMissions: [], newSnacks: [], snackCoins: 0, firstBonus: 0, record: false, unlockedMountain: null, newRiders: [], nextWall: null };
  if (s.runs === 0) res.firstBonus = FIRST_BONUS;
  s.runs += 1;
  for (const id of Object.keys(stats.eaten) as PropId[]) {
    const k = snackKey(m, id);
    if (!s.snacks[k]) {
      res.newSnacks.push(id);
      res.snackCoins += snackReward(m, id);
    }
    s.snacks[k] = (s.snacks[k] ?? 0) + stats.eaten[id]!;
  }
  for (const ms of [...s.missions]) {
    const def = MISSIONS[ms.id];
    const v = missionProgress(ms, stats);
    ms.have = v;
    if (v >= def.goal) {
      res.missionCoins += def.reward;
      res.doneMissions.push({ text: def.text(m), reward: def.reward });
      s.missions = s.missions.filter((x) => x !== ms);
      s.missionsDone += 1;
    } else if (def.scope === 'run') ms.have = 0;
  }
  fillMissions(s);
  if (stats.dist > s.best[m] + 1) {
    res.record = s.best[m] > 0;
    s.best[m] = Math.floor(stats.dist);
  }
  s.bestSize = Math.max(s.bestSize, stats.maxSize);
  s.bestCombo = Math.max(s.bestCombo, stats.maxCombo);
  s.wallsBroken[m] = Math.max(s.wallsBroken[m], stats.walls);
  if (cleared) {
    s.cleared[m] += 1;
    if (m === s.unlocked && m < MOUNTAINS.length - 1) {
      s.unlocked = m + 1;
      res.unlockedMountain = m + 1;
    }
  }
  const total = payTotal(res);
  s.bestRunCoins = Math.max(s.bestRunCoins, res.coins);
  s.coins += total;
  s.lifetimeCoins += total;
  res.newRiders = grantRiders(s);
  const zi = ZONES.findIndex((z, i) => stats.dist < ZONE_START[i] + z.length - 5);
  if (zi >= 0) res.nextWall = { zone: zi, need: ZONES[zi].wallReq * MOUNTAINS[m].scale };
  return res;
}

export function grantRiders(s: Save): RiderId[] {
  const out: RiderId[] = [];
  for (const r of RIDERS) {
    if (!r.need || s.riders.includes(r.id)) continue;
    const ok = r.need.type === 'clear' ? s.cleared[r.need.mountain] > 0 : snackCount(s) >= r.need.count;
    if (ok) {
      s.riders.push(r.id);
      out.push(r.id);
    }
  }
  return out;
}

export function buyUpgrade(s: Save, id: UpgradeId): boolean {
  const def = UPGRADES.find((u) => u.id === id)!;
  const lvl = s.levels[id];
  const cost = upgradeCost(id, lvl);
  if (lvl >= def.max || s.coins < cost) return false;
  s.coins -= cost;
  s.levels[id] = lvl + 1;
  return true;
}

export function buyRider(s: Save, id: RiderId): boolean {
  const r = RIDERS.find((x) => x.id === id)!;
  if (s.riders.includes(id)) {
    s.rider = id;
    return true;
  }
  if (r.need || s.coins < r.price) return false;
  s.coins -= r.price;
  s.riders.push(id);
  s.rider = id;
  return true;
}

// ---------------------------------------------------------------------------
// Coming back: offline snowfall and the daily gift
// ---------------------------------------------------------------------------
/** Roughly what the next upgrade costs; keeps gifts useful at every stage. */
export function goingRate(s: Save): number {
  const costs = UPGRADES.filter((u) => s.levels[u.id] < u.max).map((u) => upgradeCost(u.id, s.levels[u.id])).sort((a, b) => a - b);
  return costs.length ? costs[Math.min(2, costs.length - 1)] : 100000;
}

export const OFFLINE_CAP_H = 8;
export function offlineSnow(s: Save, now: number): { hours: number; coins: number; powder: number } | null {
  if (s.runs < 2) return null;
  const hours = Math.min(OFFLINE_CAP_H, Math.max(0, (now - s.lastSeen) / 3.6e6));
  if (hours < 0.25) return null;
  return { hours, coins: Math.round(goingRate(s) * 0.45 * hours), powder: 0.05 + 0.25 * (hours / OFFLINE_CAP_H) };
}

export const DAILY = [1, 1.5, 2, 3, 4, 5, 8];
const dayOf = (now: number): number => Math.floor((now - new Date(now).getTimezoneOffset() * 60000) / 8.64e7);
export function dailyReady(s: Save, now: number): { day: number; coins: number } | null {
  if (s.runs < 2) return null;
  const today = dayOf(now);
  if (s.dailyDay >= today) return null;
  const streak = s.dailyDay === today - 1 ? s.dailyStreak % DAILY.length : 0;
  return { day: streak, coins: Math.round(goingRate(s) * DAILY[streak]) };
}
export function claimDaily(s: Save, now: number): number {
  const d = dailyReady(s, now);
  if (!d) return 0;
  s.dailyDay = dayOf(now);
  s.dailyStreak = d.day + 1;
  s.coins += d.coins;
  s.lifetimeCoins += d.coins;
  return d.coins;
}

export const completion = (s: Save): number => {
  let done = 0;
  for (let m = 0; m < MOUNTAINS.length; m += 1) done += s.cleared[m] > 0 ? 1 : Math.min(0.99, s.best[m] / MOUNTAIN_LENGTH);
  return Math.min(100, Math.floor((done / MOUNTAINS.length) * 100));
};

const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
export function fmt(n: number): string {
  if (n < 1000) return String(Math.floor(n));
  let u = 0;
  while (n >= 1000 && u < UNITS.length - 1) { n /= 1000; u += 1; }
  const s = n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0);
  return s.replace(/\.0+$|(\.\d*[1-9])0+$/, '$1') + UNITS[u];
}
