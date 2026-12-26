/** Simulated careers: how long to each wall, how many upgrades per visit. node scripts/balance.ts [skill] [careers] [minutes] */
import { MOUNTAINS, PHYS, UPGRADES, upgradeCost, ZONES } from '../src/sim/config.ts';
import { Bot } from '../src/sim/bot.ts';
import { RunSim } from '../src/sim/run.ts';
import { applyRun, buyUpgrade, fmt, newSave } from '../src/sim/progress.ts';
import { createRng } from '../src/sim/rng.ts';

const skill = Number(process.argv[2] ?? 0.6);
const careers = Number(process.argv[3] ?? 3);
const maxMin = Number(process.argv[4] ?? 90);
const verbose = process.argv[5] === '-v';
const env = (k: string, d: number): number => Number(process.env[k] ?? d);
for (const z of ZONES) { z.meltFlat *= env('MF', 1); z.meltRate *= env('MR', 1); z.driftMass *= env('DM', 1); }
PHYS.foodMass *= env('FM', 1);
MOUNTAINS[1].heat *= env('H2', 1);
MOUNTAINS[2].heat *= env('H3', 1);
for (const u of UPGRADES) { u.growth = 1 + (u.growth - 1) * env('G', 1); u.base *= env('B', 1); }
const SHOP = 14; // seconds spent between runs
const med = (a: number[]): number => a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN;
const wallT: number[][][] = MOUNTAINS.map(() => ZONES.map(() => []));
const buys: number[] = [];
const zero: number[] = [];
const first: string[] = [];
let runsTotal = 0;
for (let c = 0; c < careers; c += 1) {
  const s = newSave();
  const rnd = createRng(1000 + c * 17);
  let clock = 0;
  let broken = 0;
  let dry = 0;
  while (clock < maxMin * 60 && s.runs < 150) {
    const sim = new RunSim({ mountain: s.mountain, levels: s.levels, rider: s.rider, seed: Math.floor(rnd() * 1e9), tutorial: s.runs === 0, freshPowder: 0 });
    const bot = new Bot(skill, rnd);
    let guard = 0;
    while (!sim.over && guard < 60 * 500) { sim.step(1 / 60, bot.think(sim, 1 / 60)); sim.events.length = 0; guard += 1; }
    clock += sim.stats.time;
    const m = s.mountain;
    while (broken < sim.stats.walls) { wallT[m][broken].push(clock / 60); broken += 1; }
    const r = applyRun(s, sim.stats, sim.reason === 'clear');
    let n = 0;
    for (;;) {
      // Cheapest-first with a small preference for snow: how casual players shop.
      const opt = UPGRADES.filter((u) => s.levels[u.id] < u.max).map((u) => ({ id: u.id, c: upgradeCost(u.id, s.levels[u.id]) * (u.id === 'pack' || u.id === 'freeze' ? 0.8 : 1) })).sort((a, b) => a.c - b.c)[0];
      if (!opt || !buyUpgrade(s, opt.id)) break;
      n += 1;
    }
    buys.push(n);
    dry = n === 0 ? dry + 1 : 0;
    zero.push(dry);
    clock += SHOP;
    runsTotal += 1;
    if (c === 0 && (s.runs <= 14 || verbose)) first.push(`#${s.runs} M${m + 1} ${sim.stats.time.toFixed(0)}s ${sim.stats.dist.toFixed(0)}m size ${sim.stats.maxSize.toFixed(1)} walls ${sim.stats.walls} coins ${fmt(r.coins)}+${fmt(r.missionCoins + r.snackCoins)} buys ${n} ${sim.reason} t=${(clock / 60).toFixed(1)}m`);
    if (r.unlockedMountain !== null) { s.mountain = r.unlockedMountain; broken = 0; }
  }
}
console.log(first.join('\n'));
console.log(`skill ${skill}: runs/career ${(runsTotal / careers).toFixed(0)}, buys per visit ${(buys.reduce((a, b) => a + b, 0) / buys.length).toFixed(2)}, longest dry streak ${Math.max(...zero)}`);
MOUNTAINS.forEach((m, i) => { if (wallT[i][0].length) console.log(m.name, wallT[i].map((a, k) => `W${k + 1} ${med(a).toFixed(1)}m(${a.length}/${careers})`).join('  ')); });
