/* Headless simulation tests. Run with: npm run test:unit */
import { LEVELS, levelById } from '../../src/game/levels';
import { buildNetwork } from '../../src/sim/buildNetwork';
import { TrafficSim } from '../../src/sim/TrafficSim';
import type { Vehicle } from '../../src/sim/Vehicle';
import { collectKeys, placeholders } from '../../src/i18n/keys';
import { DICTS, langFromLocale, setLang, t } from '../../src/i18n';

let failures = 0;
const results: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!ok) failures++;
}

const DT = 1 / 30;

function makeSim(levelId: number, overrides = {}) {
  const level = levelById(levelId);
  const { net, signals } = buildNetwork(level);
  const sim = new TrafficSim(net, { ...level.sim, ...overrides });
  sim.setSeed(42);
  return { level, net, signals, sim };
}

function run(sim: TrafficSim, signals: ReturnType<typeof makeSim>['signals'], seconds: number, each?: (t: number) => void) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    for (const s of signals) s.update(DT, sim.time);
    sim.step(DT);
    each?.(sim.time);
  }
}

// 1. Network sanity for every level
for (const level of LEVELS) {
  const { net } = buildNetwork(level);
  const badLanes = net.lanes.filter((l) => !l.ring && l.to?.kind !== 'edge' && l.out.length === 0);
  check(`L${level.id} every non-exit lane has an outgoing connection`, badLanes.length === 0, `${badLanes.length} dead-end lanes`);
  check(`L${level.id} has entries and exits`, net.entries.length > 0 && net.exits.length > 1, `${net.entries.length} entries / ${net.exits.length} exits`);
  const short = net.lanes.filter((l) => l.length < 8);
  check(`L${level.id} no degenerate lanes`, short.length === 0 || short.every((l) => l.ring), `${short.length} short`);
}

// 2. Vehicles stop at red: hold one phase forever with no rule breaking.
{
  const { sim, signals } = makeSim(1, { ruleBreak: 0, spawnRate: 20 });
  const ctrl = signals[0];
  ctrl.mode = 'manual';
  let entriesOnRed = 0;
  sim.events.on('redRun', () => entriesOnRed++);
  run(sim, signals, 90);
  check('Vehicles stop at red lights (ruleBreak=0)', entriesOnRed === 0, `${entriesOnRed} red-light entries`);
  const redHeads = ctrl.heads.filter((h) => h.state === 'red');
  const queued = redHeads.reduce((a, h) => a + h.queue, 0);
  check('Queues form on red approaches', queued >= 2, `${queued} queued`);
  // Spacing: no two vehicles in the same lane overlap.
  let overlaps = 0;
  for (const e of sim.net.edges) {
    const l = e.vehicles as Vehicle[];
    for (let i = 1; i < l.length; i++) if (l[i].s - l[i - 1].s < (l[i].length + l[i - 1].length) / 2 - 0.05) overlaps++;
  }
  check('Queued vehicles keep spacing (no same-lane overlaps)', overlaps === 0, `${overlaps} overlaps`);
  // Minimum gap in queues
  let minGap = Infinity;
  for (const e of sim.net.edges) {
    const l = e.vehicles as Vehicle[];
    for (let i = 1; i < l.length; i++) minGap = Math.min(minGap, l[i].s - l[i].length / 2 - (l[i - 1].s + l[i - 1].length / 2));
  }
  check('Minimum bumper gap in queues >= 0.8 m', minGap >= 0.8, `min gap ${minGap.toFixed(2)} m`);

  // 3. Smooth acceleration and discharge when switched to green: a controlled straight-through queue.
  sim.reset();
  sim.spawning = false;
  const net = sim.net;
  const west = net.entries.find((e) => e.from!.id === 'w')!;
  const east = net.junctions.get('e')!;
  ctrl.goTo(ctrl.phases.findIndex((ph) => ph.some((h) => h.side === 'N')));
  run(sim, signals, 6);
  for (let k = 0; k < 10; k++) {
    sim.spawnVehicle({ entry: west, dest: east, kind: 'sedan', pers: 'professional' });
    run(sim, signals, 2.2);
  }
  run(sim, signals, 20);
  const westHead = ctrl.heads.find((h) => h.side === 'W')!;
  check('Straight queue forms at red', westHead.queue >= 8, `${westHead.queue} queued`);
  let maxAcc = 0;
  const entered = new Set<number>();
  ctrl.request(westHead);
  const t0 = sim.time;
  let firstEntry = -1;
  run(sim, signals, 25, () => {
    for (const v of sim.vehicles) {
      if (v.state !== 'drive') continue;
      maxAcc = Math.max(maxAcc, v.acc);
      if (v.edge.kind === 'conn' && v.edge.head === westHead && !entered.has(v.id)) {
        entered.add(v.id);
        if (firstEntry < 0) firstEntry = sim.time - t0;
      }
    }
  });
  check('Straight queue discharges after green (>= 8 of 10 in 25 s)', entered.size >= 8, `${entered.size} entered, first after ${firstEntry.toFixed(1)} s (incl. ${(ctrl.timings.yellow + ctrl.timings.allRed).toFixed(1)} s clearance)`);
  check('Acceleration stays within comfortable limits', maxAcc <= 5.6, `max accel ${maxAcc.toFixed(2)} m/s²`);
}

// 4. All turns are used; deadlock-free under auto timers for every level.
for (const level of LEVELS) {
  const { sim, signals } = makeSim(level.id, { ruleBreak: 0.3 });
  for (const s of signals) s.mode = 'auto';
  const turnsUsed = new Set<string>();
  sim.events.on('spawn', ({ v }) => { for (const e of v.route) if (e.kind === 'conn') turnsUsed.add(e.turn); });
  run(sim, signals, 300);
  const stuck = sim.vehicles.filter((v) => v.state === 'drive' && sim.time - v.lastProgressT > 60).length;
  check(`L${level.id} auto-timers: traffic flows for 5 min`, sim.delivered > 30, `${sim.delivered} delivered, ${sim.vehicles.length} active, ${sim.accidents} accidents, ${sim.gaveUp} gave up`);
  check(`L${level.id} no permanent deadlock`, stuck <= 2 && sim.gaveUp <= Math.max(3, sim.delivered * 0.05), `${stuck} stuck >60s, ${sim.gaveUp} gave up`);
  if (level.id === 1 || level.id === 4) check(`L${level.id} uses straight, left and right turns`, ['straight', 'left', 'right'].every((t) => turnsUsed.has(t)), [...turnsUsed].join(','));
  if (level.id === 5) check('L5 roundabout entries/exits used', turnsUsed.has('enter') && turnsUsed.has('exit') && turnsUsed.has('ring'), [...turnsUsed].join(','));
}

// 5. Personalities produce different behaviour.
{
  // Free-flow cruising speed: the fastest each driver ever went, averaged per personality.
  const best = new Map<number, { p: string; v: number }>();
  const { sim, signals } = makeSim(2, { spawnRate: 12, personalities: { aggressive: 1, inexperienced: 1, calm: 1 } });
  for (const s of signals) s.mode = 'auto';
  run(sim, signals, 240, () => {
    for (const v of sim.vehicles) if (v.state === 'drive' && v.edge.kind === 'lane') {
      const b = best.get(v.id);
      if (!b || v.v > b.v) best.set(v.id, { p: v.pers.id, v: v.v });
    }
  });
  const by = (p: string) => { const a = [...best.values()].filter((x) => x.p === p).map((x) => x.v); return a.reduce((x, y) => x + y, 0) / Math.max(1, a.length); };
  const agg = by('aggressive'), inexp = by('inexperienced');
  check('Aggressive drivers cruise faster than inexperienced ones', agg > inexp * 1.15, `aggressive ${agg.toFixed(1)} m/s vs inexperienced ${inexp.toFixed(1)} m/s`);
}

// 6. Conflicting greens in chaos cause collisions; incidents are cleared.
{
  const { sim, signals } = makeSim(1, { chaos: true, spawnRate: 60, ruleBreak: 1, clearTime: 10, maxVehicles: 60, personalities: { aggressive: 3, impatient: 2, distracted: 2, calm: 1 } });
  const c = signals[0];
  c.independent = true;
  for (const h of c.heads) if (h.state !== 'green') c.request(h);
  let cleared = 0;
  sim.events.on('incidentCleared', () => cleared++);
  run(sim, signals, 120);
  check('Chaos: conflicting greens produce crashes', sim.accidents > 0, `${sim.accidents} accidents`);
  check('Chaos: incidents get cleared (no permanent block)', cleared > 0, `${cleared} cleared`);
}

// 7. Restart clears state
{
  const { sim, signals } = makeSim(4);
  run(sim, signals, 30);
  sim.reset();
  const leftovers = sim.net.edges.reduce((a, e) => a + e.vehicles.length + e.blockers.length, 0);
  check('Reset clears all vehicles and blockers', sim.vehicles.length === 0 && leftovers === 0 && sim.delivered === 0, `${leftovers} leftovers`);
}

// 8. Performance: 200 vehicles step cost
{
  const { sim, signals } = makeSim(4, { spawnRate: 400, maxVehicles: 200 });
  for (const s of signals) s.mode = 'auto';
  run(sim, signals, 40);
  const n = sim.vehicles.length;
  const t0 = performance.now();
  run(sim, signals, 10);
  const ms = (performance.now() - t0) / (10 / DT);
  check('Sim step with ~200 vehicles under 4 ms', ms < 4, `${n} vehicles, ${ms.toFixed(2)} ms/step`);
}

// 9. Localization: every language translates every key, keeps placeholders, has no stale keys
{
  const keys = collectKeys(new URL('../../src', import.meta.url).pathname);
  check('i18n: found translatable keys', keys.length > 200, `${keys.length} keys`);
  for (const [lang, dict] of Object.entries(DICTS)) {
    const missing = keys.filter((k) => !(k in dict) || !dict[k].trim());
    const badPh = keys.filter((k) => k in dict && placeholders(k) !== placeholders(dict[k]));
    const stale = Object.keys(dict).filter((k) => !keys.includes(k));
    check(`i18n ${lang}: complete`, missing.length === 0, missing.length ? `${missing.length} missing, e.g. ${JSON.stringify(missing.slice(0, 3))}` : '');
    check(`i18n ${lang}: placeholders intact`, badPh.length === 0, badPh.slice(0, 3).join(' | '));
    check(`i18n ${lang}: no stale keys`, stale.length === 0, stale.slice(0, 3).join(' | '));
  }
  check('i18n: locale detection', langFromLocale('pt-BR') === 'pt' && langFromLocale('it_IT') === 'it' && langFromLocale('ja-JP') === 'en' && langFromLocale(undefined) === 'en');
  setLang('it');
  const it = t('Deliver {n} vehicles', { n: 25 });
  setLang('en');
  check('i18n: interpolation', it.includes('25') && t('Deliver {n} vehicles', { n: 25 }) === 'Deliver 25 vehicles', it);
}

console.log(results.join('\n'));
console.log(`\n${results.length - failures}/${results.length} passed`);
process.exit(failures ? 1 : 0);
