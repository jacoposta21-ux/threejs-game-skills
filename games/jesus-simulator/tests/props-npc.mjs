/**
 * Village stability: NPCs must not get stuck on objects, and crates/barrels/pots
 * must not jitter, fly or get shoved around by people walking past.
 * Simulates the village for a few in-game minutes with Yeshua standing in the
 * market (no input), then reports:
 *  - NPCs that stopped making progress (stuck checks) and teleport-unsticks;
 *  - props that moved without any miracle (pushed by walkers), the fastest prop
 *    speed, and props launched upward.
 * Usage: node tests/props-npc.mjs [url] [outDir]   (env SIM_SECONDS, default 150)
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/props-npc';
const SECONDS = Number(process.env.SIM_SECONDS || 150);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
page.setDefaultTimeout(1800000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');

const r = await page.evaluate(async (seconds) => {
  const S = window.__JESUS_SIM__.session;
  S.loop.stop();
  S.romans.setActive(false);
  S.suppressLockPause = true;
  S.player.teleport(6, 0, -20, Math.PI); // by the market, out of the main lanes
  const idle = { moveX: 0, moveY: 0, sprint: false, jump: false, jumpHeld: false, interact: false, vehicle: false, map: false, primary: false, cast: false, castHeld: false, aim: false, slot: null, lookX: 0, lookY: 0, zoom: 0, command: false };
  S.input.read = () => ({ ...idle });
  const unstuck = [];
  S.bus.on('npc:unstuck', (e) => { const n = S.npcs.byId.get(e.entityId); unstuck.push({ id: e.entityId, x: +n.pos.x.toFixed(1), z: +n.pos.z.toFixed(1) }); });
  const props = S.world.propSystem.props.filter((p) => ['crate', 'barrel', 'pot'].includes(p.type));
  const home = new Map(props.map((p) => [p, { ...p.body.translation() }]));
  let maxSpeed = 0; let maxSpeedProp = ''; let launched = 0; const moved = new Set(); let stuckChecks = 0;
  const steps = Math.round(seconds * 60);
  let t = 0;
  for (let i = 0; i < steps; i += 1) {
    S.intent = { ...idle };
    S.fixedUpdate(1 / 60);
    t += 1 / 60;
    if (i % 2 === 0) { S.pausedForScreenshot = false; S.update(1 / 30, 1, 50 + t); S.pausedForScreenshot = true; }
    if (i % 30 === 0) {
      for (const p of props) {
        if (p.broken) continue;
        const v = p.body.linvel();
        const sp = Math.hypot(v.x, v.y, v.z);
        if (sp > maxSpeed) { maxSpeed = sp; maxSpeedProp = p.id; }
        if (v.y > 2.5) launched += 1;
        const h = home.get(p); const c = p.body.translation();
        if (Math.hypot(c.x - h.x, c.z - h.z) > 0.6) moved.add(p.id);
      }
      for (const n of S.npcs.npcs) if (n.stuck >= 1) stuckChecks += 1;
    }
    if (i % 600 === 0) await new Promise((res) => setTimeout(res, 0));
  }
  const near = (n) => {
    let best = null; let bd = 9;
    for (const p of props) { const c = p.body.translation(); const d = Math.hypot(c.x - n.x, c.z - n.z); if (d < bd) { bd = d; best = p.type; } }
    return best ? `${best}@${bd.toFixed(1)}m` : 'no prop nearby';
  };
  // ---- 2. Yeshua walks into the crates by the workshop for 3 s: they must not jitter or fly
  const pair = props.filter((p) => p.type === 'crate' && Math.hypot(p.home.x + 23.15, p.home.z - 19.05) < 2);
  for (const p of pair) S.world.propSystem.resetProp(p);
  const c0 = pair[0].body.translation();
  S.player.teleport(c0.x + 2.2, 0, c0.z, -Math.PI / 2);
  S.cam.yaw = Math.PI / 2; // camera behind, facing -x
  let walkMax = 0; let walkUp = 0; let flips = 0; let lastVx = 0;
  for (let i = 0; i < 180; i += 1) {
    S.intent = { ...idle, moveY: 1 };
    S.input.read = () => ({ ...idle, moveY: 1 });
    S.fixedUpdate(1 / 60);
    if (i % 2 === 0) { S.pausedForScreenshot = false; S.update(1 / 30, 1, 50 + t + i / 60); S.pausedForScreenshot = true; }
    for (const p of pair) {
      const v = p.body.linvel();
      walkMax = Math.max(walkMax, Math.hypot(v.x, v.y, v.z));
      walkUp = Math.max(walkUp, v.y);
      if (p === pair[0]) { if (Math.sign(v.x) !== Math.sign(lastVx) && Math.abs(v.x) > 0.2) flips += 1; lastVx = v.x; }
    }
  }
  S.input.read = () => ({ ...idle });
  // ---- 3. Divine Push scatters the market crates/barrels into the street, then people walk by for 60 s
  for (const p of props) S.world.propSystem.resetProp(p);
  S.unlockAllForTest();
  S.player.teleport(0, 0, -12.5, Math.PI);
  S.playerState.yaw = Math.PI;
  S.cam.yaw = 0;
  S.playerState.selectedMiracle = 0;
  S.miracles.tryCast('miracle.divine-push');
  // and, to be sure people meet them, drop crates and barrels right on the busiest lanes around the square
  const lanes = [[4, 6], [-6, 4], [8, -4], [-3, -9], [11, 3], [-10, -2], [2, 12], [-12, 9]];
  props.filter((p) => p.type !== 'pot').slice(0, lanes.length).forEach((p, k) => {
    const [x, z] = lanes[k];
    p.body.setTranslation({ x, y: window.__JESUS_SIM__.terrainHeight(x, z) + 0.6, z }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  });
  S.player.teleport(0, 0, 18, Math.PI);
  const unstuck2Start = unstuck.length;
  let stuck2 = 0;
  for (let i = 0; i < 3600; i += 1) {
    S.intent = { ...idle };
    S.fixedUpdate(1 / 60);
    if (i % 2 === 0) { S.pausedForScreenshot = false; S.update(1 / 30, 1, 60 + t + i / 60); S.pausedForScreenshot = true; }
    if (i % 30 === 0) for (const n of S.npcs.npcs) if (n.stuck >= 2) stuck2 += 1;
    if (i % 600 === 0) await new Promise((res) => setTimeout(res, 0));
  }
  const scatter = { unsticks: unstuck.length - unstuck2Start, stuckSamples: stuck2 };
  return { walk: { maxSpeed: +walkMax.toFixed(2), maxUp: +walkUp.toFixed(2), flips }, scatter, seconds, props: props.length, moved: moved.size, movedIds: [...moved].slice(0, 12), maxSpeed: +maxSpeed.toFixed(2), maxSpeedProp, launched, unstuck: unstuck.map((u) => ({ ...u, near: near(u) })), stuckChecks };
}, SECONDS);
await browser.close();
console.log(JSON.stringify(r, null, 1));
const ok = r.unstuck.length <= 1 && r.moved <= 2 && r.launched === 0 && r.maxSpeed < 3 && r.walk.maxSpeed < 3.5 && r.walk.maxUp < 1 && r.walk.flips < 6 && r.scatter.unsticks <= 1 && r.scatter.stuckSamples < 10 && errors.length === 0;
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ ok, ...r, errors }, null, 2));
console.log(`${ok ? 'PASS' : 'FAIL'} village stability over ${SECONDS} s: ${r.unstuck.length} NPC unsticks, ${r.moved} props shoved by walkers, max prop speed ${r.maxSpeed} m/s, ${r.launched} launched · walking into crates: ${JSON.stringify(r.walk)} · after a Divine Push: ${JSON.stringify(r.scatter)}`);
process.exit(ok ? 0 : 1);
