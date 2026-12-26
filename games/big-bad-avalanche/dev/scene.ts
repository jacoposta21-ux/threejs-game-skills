/** Dev-only: the bot plays to a distance and one frame is drawn. /dev/scene.html?d=900&m=0&lv=8 */
import '@fontsource/titan-one/latin.css';
import { UPGRADES } from '../src/sim/config';
import type { RiderId, UpgradeId } from '../src/sim/config';
import { Bot } from '../src/sim/bot';
import { RunSim } from '../src/sim/run';
import { createRng } from '../src/sim/rng';
import { Stage } from '../src/view/stage';

const q = new URLSearchParams(location.search);
const n = (k: string, d: number): number => Number(q.get(k) ?? d);
await document.fonts.load('64px "Titan One"');
const stage = new Stage(document.getElementById('c') as HTMLCanvasElement, false);
stage.autoQuality = false;
stage.resize(innerWidth, innerHeight);
stage.setMountain(n('m', 0));
stage.setRider((q.get('r') ?? 'yeti') as RiderId);
const levels = Object.fromEntries(UPGRADES.map((u) => [u.id, n('lv', 0)])) as Record<UpgradeId, number>;
const sim = new RunSim({ mountain: n('m', 0), levels, rider: 'yeti', seed: n('seed', 5), tutorial: false, freshPowder: 0 });
stage.startRun(sim, n('best', 0));
const bot = new Bot(0.95, createRng(3));
const goal = n('d', 100);
if (q.has('size')) { sim.d = Math.max(0, goal - 70); sim.prevD = sim.d; sim.mass = n('size', 3) ** 2; }
let t = 0;
const dt = 1 / 60;
while (sim.d < goal && !sim.over) {
  sim.step(dt, bot.think(sim, dt));
  t += dt;
  const near = goal - sim.d < 45;
  if (q.has('size')) sim.mass = Math.max(sim.mass, n('size', 3) ** 2 * 0.95);
  for (const e of sim.events) if (near) stage.event(e, sim);
  sim.events.length = 0;
  if (near) stage.render(dt, 1, sim, t, false);
}
const i = stage.renderer.info.render;
console.log(`d=${sim.d.toFixed(0)} size=${sim.size.toFixed(1)} over=${sim.over} calls=${i.calls} tris=${i.triangles} t=${t.toFixed(1)}`);
document.title = 'ready';
