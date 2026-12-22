/**
 * Edge cases around the round-3 changes that the other suites do not cover:
 *  - fast travel to every place: arrival on dry, open ground (not in a wall, not in the water) and free to walk;
 *  - swimming: from the middle of the lake Yeshua can swim back to the shore and climb out;
 *  - Walk on Water cast while swimming lifts him onto the surface;
 *  - a mission completed while riding: the break card, then the ride goes on;
 *  - a mission completed while wanted: the legion is frozen behind the card (no arrest during it);
 *  - fast travel while riding dismounts; while wanted it is refused; the arrival is saved;
 *  - the rewarded Faith card comes back once the cooldown is over;
 *  - P / M do nothing while the break card is up.
 * The local platform (no ads) is used, so fast travel is free here; review3.mjs covers the ad paths.
 * Usage: node tests/supercheck.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/supercheck';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(600000);
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.stack || e.message));
const S = (fn, a) => page.evaluate(fn, a);
const diag = () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
const waitFrames = async (n) => { const s = (await diag()).frame; await page.waitForFunction((f) => window.__THREE_GAME_DIAGNOSTICS__.frame >= f, s + n); };

await page.goto(url);
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
await S(() => {
  const s = window.__JESUS_SIM__.session;
  s.romans.setActive(false);
  s.suppressLockPause = true;
  s.unlockAllForTest();
  s.loop.stop(); // deterministic stepping from here on
});
const step = (sec) => S((t) => window.__JESUS_SIM__.session.simulate(t), sec);
const pos = () => S(() => { const p = window.__JESUS_SIM__.session.playerState; return { x: p.position.x, y: p.position.y, z: p.position.z, swimming: !!p.swimming, grounded: !!p.grounded, onWater: !!p.onWater }; });
const hold = async (key, sec) => { await page.keyboard.down(key); await step(sec); await page.keyboard.up(key); };

// which way does W move for a given camera yaw? (measured, not assumed)
await S(() => { const s = window.__JESUS_SIM__.session; s.player.teleport(-9, 0, 4, 0); s.cam.yaw = 0; });
await step(0.5);
let p0 = await pos();
await hold('KeyW', 1);
let p1 = await pos();
const yawOffset = Math.atan2(p1.x - p0.x, p1.z - p0.z); // heading of W at yaw 0
const faceHeading = (h) => S((y) => { window.__JESUS_SIM__.session.cam.yaw = y; }, h - yawOffset);

// ---- 1. fast travel to every place
const landmarkIds = await S(() => {
  const s = window.__JESUS_SIM__.session;
  // discover everything so every place is a destination
  for (const id of ['landmark.town-well', 'landmark.market', 'landmark.workshop', 'landmark.synagogue', 'landmark.lookout', 'landmark.olive-grove', 'landmark.watchtower', 'landmark.galilee-shore',
    'landmark.farmstead', 'landmark.goat-hill', 'landmark.hamlet', 'landmark.isle', 'landmark.outpost', 'landmark.circus', 'landmark.oasis', 'landmark.caravan']) s.worldState.discovered.add(id);
  return s.pauseContext().travel.map((t) => t.id);
});
const travel = [];
for (const id of landmarkIds) {
  const r = await page.evaluate(async (lid) => {
    const s = window.__JESUS_SIM__.session;
    let res = await s.fastTravel(lid);
    if (res === 'here') {
      // already at that place (travel there is refused on purpose): start from the other side of the map
      for (const far of [[60, 150], [-120, 40], [100, -150], [0, 8]]) {
        s.player.teleport(far[0], window.__JESUS_SIM__.terrainHeight(far[0], far[1]) + 0.2, far[1], 0);
        s.simulate(0.2);
        res = await s.fastTravel(lid);
        if (res !== 'here') break;
      }
    }
    s.simulate(1.2);
    const p = s.playerState.position;
    const { terrainHeight, waterDepth } = window.__JESUS_SIM__;
    return { id: lid, res, x: +p.x.toFixed(1), z: +p.z.toFixed(1), above: +(p.y - terrainHeight(p.x, p.z)).toFixed(2), depth: +waterDepth(p.x, p.z).toFixed(2), swimming: !!s.playerState.swimming, grounded: !!s.playerState.grounded };
  }, id);
  // free to walk: back away from the place (toward where we came from), then forward again
  const a = await pos();
  await hold('KeyS', 1.5);
  const b = await pos();
  await hold('KeyW', 1.5);
  const c = await pos();
  r.back = +Math.hypot(b.x - a.x, b.z - a.z).toFixed(2);
  r.fwd = +Math.hypot(c.x - b.x, c.z - b.z).toFixed(2);
  r.ok = r.res === 'travelled' && !r.swimming && r.depth < 0.6 && r.grounded && r.above < 1.6 && r.back > 0.8 && r.fwd > 0.8 && r.back + r.fwd > 3; // the small isle: backing up can lead into the lake (swimming)
  travel.push(r);
  await page.screenshot({ path: `${out}/travel-${id.replace('landmark.', '')}.png` }).catch(() => {});
}
check('Fast travel: every one of the places lands on open, dry ground and Yeshua can walk away', travel.length >= 16 && travel.every((t) => t.ok),
  JSON.stringify(travel.filter((t) => !t.ok).length ? travel.filter((t) => !t.ok) : `${travel.length} places`));

// ---- 2. swim back to the shore from the middle of the lake
const lake = await S(() => {
  const { waterDepth } = window.__JESUS_SIM__;
  let best = null;
  for (let x = 60; x <= 220; x += 4) for (let z = -120; z <= 100; z += 4) {
    const d = waterDepth(x, z);
    if (d > 3 && (!best || d > best.d)) best = { x, z, d };
  }
  // the nearest shore from there
  let shore = null;
  for (let i = 0; i < 32; i += 1) {
    const h = (i / 32) * Math.PI * 2;
    for (let r = 2; r < 200; r += 1) {
      const x = best.x + Math.sin(h) * r;
      const z = best.z + Math.cos(h) * r;
      if (waterDepth(x, z) < 0.2) { if (!shore || r < shore.r) shore = { h, r }; break; }
    }
  }
  return { ...best, shore };
});
await S(({ x, z }) => { const s = window.__JESUS_SIM__.session; s.player.teleport(x, 0.2, z, 0); }, lake);
await step(1.5);
const startSwim = await pos();
await faceHeading(lake.shore.h);
let t = 0;
let swimEnd = await pos();
await page.keyboard.down('ShiftLeft');
for (; t < 120; t += 4) {
  await hold('KeyW', 4);
  swimEnd = await pos();
  if (!swimEnd.swimming && swimEnd.grounded) break;
}
await page.keyboard.up('ShiftLeft');
await hold('KeyW', 2);
const ashore = await S(() => { const p = window.__JESUS_SIM__.session.playerState; return { swimming: !!p.swimming, depth: +window.__JESUS_SIM__.waterDepth(p.position.x, p.position.z).toFixed(2), grounded: !!p.grounded }; });
check('Swimming: from the deepest point of the lake Yeshua swims to the nearest shore and walks out', startSwim.swimming && !ashore.swimming && ashore.depth < 0.6,
  `start=${JSON.stringify({ d: lake.d, shoreDist: lake.shore.r })} swimming=${startSwim.swimming} after≈${t + 4}s ${JSON.stringify(ashore)}`);

// ---- 3. Walk on Water cast while swimming
await S(({ x, z }) => { const s = window.__JESUS_SIM__.session; s.player.teleport(x, 0.2, z, 0); }, lake);
await step(1.5);
const beforeCast = await pos();
await S(() => { const s = window.__JESUS_SIM__.session; s.miracles.castWaterWalk(); });
await step(1.5);
const afterCast = await pos();
check('Walk on Water cast while swimming lifts Yeshua onto the surface', beforeCast.swimming && afterCast.onWater && !afterCast.swimming && afterCast.y > -0.3,
  `before=${JSON.stringify(beforeCast)} after=${JSON.stringify(afterCast)}`);
await S(() => { const s = window.__JESUS_SIM__.session; s.miracles.endWaterWalk('expired'); });

// ---- 3b. followers do not walk into the lake after a swimming Yeshua; they wait on the shore
const fol = await S((lk) => {
  const s = window.__JESUS_SIM__.session;
  const { waterDepth, terrainHeight } = window.__JESUS_SIM__;
  // a dry spot on the shore nearest to the deep point
  let r = lk.shore.r + 3;
  let sx = lk.x + Math.sin(lk.shore.h) * r;
  let sz = lk.z + Math.cos(lk.shore.h) * r;
  for (; waterDepth(sx, sz) > 0 && r < lk.shore.r + 40; r += 1) { sx = lk.x + Math.sin(lk.shore.h) * r; sz = lk.z + Math.cos(lk.shore.h) * r; }
  s.player.teleport(sx, terrainHeight(sx, sz) + 0.2, sz, lk.shore.h + Math.PI);
  const picks = s.npcs.npcs.filter((n) => !n.hidden && n.def.generic && !n.follower).slice(0, 3);
  picks.forEach((n, i) => { s.npcs.recruit(n); s.npcs.place(n, sx + 1.5 + i, terrainHeight(sx + 1.5 + i, sz + 2), sz + 2); });
  s.simulate(2);
  // Yeshua swims out to the deep point; followers get 20 s to "follow"
  s.player.teleport(lk.x, 0.2, lk.z, 0);
  let worst = 0;
  for (let i = 0; i < 20; i += 1) {
    s.simulate(1);
    for (const n of picks) worst = Math.max(worst, waterDepth(n.pos.x, n.pos.z));
  }
  // back on land: they catch up again
  s.player.teleport(sx, terrainHeight(sx, sz) + 0.2, sz, 0);
  s.simulate(8);
  // measured to Yeshua himself (he may have stepped off the exact spot he was placed on)
  const pp = s.playerState.position;
  const near = picks.map((n) => +Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z).toFixed(1));
  const info = picks.map((n) => ({ id: n.id, x: +n.pos.x.toFixed(1), z: +n.pos.z.toFixed(1), d: +waterDepth(n.pos.x, n.pos.z).toFixed(2), ov: n.override?.type ?? null, f: !!n.follower, w: !!n.follower?.waiting }));
  const pl = s.playerState.position; const ply = { x: +pl.x.toFixed(1), z: +pl.z.toFixed(1), sx: +sx.toFixed(1), sz: +sz.toFixed(1), swim: !!s.playerState.swimming, hour: s.clock?.hour ?? s.time?.hour ?? null };
  for (const n of picks) { n.follower = null; }
  return { worst: +worst.toFixed(2), near, n: picks.length, info, ply };
}, lake);
check('Followers wait on the shore while Yeshua swims (never wade in), then catch up on land', fol.n === 3 && fol.worst <= 0.6 && fol.near.every((d) => d < 8), JSON.stringify(fol));
await S(() => window.__JESUS_SIM__.session.player.teleport(-9, 0, 4, 0));
await step(1);

// ---- 4. mission complete while riding: card, then the ride goes on
const rideBreak = await S(() => {
  const s = window.__JESUS_SIM__.session;
  s.mountForTest('vehicle.donkey.joseph');
  s.simulate(0.5);
  s.missions.accept('mission.wedding');
  for (let i = 0; i < 6 && !s.missions.done().includes('mission.wedding'); i += 1) s.missions.advance('mission.wedding');
  s.update(1 / 60, 1, 1); // the playing tick opens the queued card
  return { screen: s.screen, ridden: !!s.vehicles.ridden };
});
// P and M must not open anything while the card is up
await page.keyboard.press('KeyP');
await page.keyboard.press('KeyM');
await S(() => { const s = window.__JESUS_SIM__.session; for (let i = 0; i < 120; i += 1) s.update(1 / 60, 1, 1 + i / 60); });
const duringBreak = await S(() => ({ screen: window.__JESUS_SIM__.session.screen, ready: !!window.__JESUS_SIM__.session.brk?.ready, pause: !document.querySelector('#pause').hidden, map: !document.querySelector('#worldmap').hidden }));
await page.keyboard.press('KeyE');
await S(() => { const s = window.__JESUS_SIM__.session; for (let i = 0; i < 4; i += 1) s.update(1 / 60, 1, 4 + i / 60); });
const afterBreak = await S(() => ({ screen: window.__JESUS_SIM__.session.screen, ridden: !!window.__JESUS_SIM__.session.vehicles.ridden }));
const v0 = await S(() => { const v = window.__JESUS_SIM__.session.vehicles.ridden; return { x: v.pos.x, z: v.pos.z }; });
await hold('KeyW', 1.5);
const v1 = await S(() => { const v = window.__JESUS_SIM__.session.vehicles.ridden; return v && { x: v.pos.x, z: v.pos.z }; });
const rode = v1 ? Math.hypot(v1.x - v0.x, v1.z - v0.z) : 0;
check('Mission completed while riding: the card stops play (P/M ignored), E continues and the ride goes on', rideBreak.screen === 'break' && rideBreak.ridden && duringBreak.screen === 'break' && duringBreak.ready && !duringBreak.pause && !duringBreak.map && afterBreak.screen === 'playing' && afterBreak.ridden && rode > 1.5,
  `${JSON.stringify({ rideBreak, duringBreak, afterBreak })} rode=${rode.toFixed(1)} m`);

// ---- 5. fast travel while riding dismounts; while wanted it is refused
const rideTravel = await page.evaluate(async () => {
  const s = window.__JESUS_SIM__.session;
  const res = await s.fastTravel('landmark.market');
  s.simulate(0.5);
  return { res, ridden: !!s.vehicles.ridden, mode: s.playerState.mode || null, d: Math.hypot(s.playerState.position.x - 0, s.playerState.position.z + 27) };
});
const wantedTravel = await page.evaluate(async () => {
  const s = window.__JESUS_SIM__.session;
  s.romans.setActive(true);
  s.romans.attention.heat = 2.5; // two stars
  const before = { x: s.playerState.position.x, z: s.playerState.position.z };
  const res = await s.fastTravel('landmark.town-well');
  const moved = Math.hypot(s.playerState.position.x - before.x, s.playerState.position.z - before.z);
  s.romans.pardon();
  s.romans.setActive(false);
  return { res, moved };
});
check('Fast travel: riding → you arrive on foot; wanted → refused (no move)', rideTravel.res === 'travelled' && !rideTravel.ridden && rideTravel.d < 12 && wantedTravel.res === 'wanted' && wantedTravel.moved < 0.01,
  JSON.stringify({ rideTravel, wantedTravel }));

// ---- 6. the arrival is saved (Save & Quit → Continue puts you there)
await page.evaluate(async () => { const s = window.__JESUS_SIM__.session; await s.fastTravel('landmark.synagogue'); s.simulate(0.5); s.saveGame(); });
const savedAt = await pos();
await page.reload();
await page.waitForSelector('#menu:not([hidden])');
await page.click('#btn-play');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
const loadedAt = await S(() => { const p = window.__JESUS_SIM__.session.playerState.position; return { x: p.x, z: p.z }; });
check('Fast travel arrival is kept by the save', Math.hypot(loadedAt.x - savedAt.x, loadedAt.z - savedAt.z) < 3, `saved=${savedAt.x.toFixed(1)},${savedAt.z.toFixed(1)} loaded=${loadedAt.x.toFixed(1)},${loadedAt.z.toFixed(1)}`);

// ---- 7. rewarded Faith card: cooldown shown, then back after it expires (SDK double with ads)
await page.close();
const p2 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
p2.setDefaultTimeout(600000);
p2.on('pageerror', (e) => errors.push(e.stack || e.message));
p2.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await p2.addInitScript(() => {
  window.__PLATFORM_SDK__ = {
    environment: 'crazygames', init: async () => {},
    game: { settings: { muteAudio: false }, loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {}, addSettingsChangeListener() {} },
    ad: { requestAd: (type, cb) => { setTimeout(() => cb.adStarted?.(), 20); setTimeout(() => cb.adFinished?.(), 200); } },
    data: { getItem: (k) => localStorage.getItem(`__s.${k}`), setItem: (k, v) => localStorage.setItem(`__s.${k}`, v), removeItem: (k) => localStorage.removeItem(`__s.${k}`) },
  };
});
await p2.goto(url);
await p2.waitForSelector('#menu:not([hidden])');
await p2.click('#btn-play');
await p2.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
const cd = await p2.evaluate(async () => {
  const s = window.__JESUS_SIM__.session;
  s.romans.setActive(false);
  s.suppressLockPause = true;
  s.pause();
  document.querySelector('.pause-nav [data-tab="miracles"]').click();
  const f0 = s.playerState.faith;
  await s.rewardedFaith();
  const second = await s.rewardedFaith(); // during the cooldown: refused
  s.ui.openPause(s.pauseContext());
  document.querySelector('.pause-nav [data-tab="miracles"]').click();
  const cooling = document.querySelector('#reward-card')?.textContent.replace(/\s+/g, ' ').trim();
  s.rewardReadyAt = Date.now() - 1; // the 90 s are over
  s.ui.openPause(s.pauseContext());
  document.querySelector('.pause-nav [data-tab="miracles"]').click();
  const btn = document.querySelector('#btn-rewarded');
  const back = !!btn && !btn.disabled;
  const badge = document.querySelector('.pause-nav [data-tab="miracles"]').classList.contains('has-reward');
  return { gained: s.playerState.faith - f0, second, cooling: (cooling || '').match(/NEXT SIGN IN \S+/i)?.[0] || cooling?.slice(0, 80), back, badge };
});
check('Rewarded Faith: +10, refused during the cooldown (timer shown), offered again once it is over', cd.gained === 10 && cd.second === 'cooldown' && /NEXT SIGN IN \d+:\d\d/i.test(cd.cooling || '') && cd.back && cd.badge, JSON.stringify(cd));
await p2.screenshot({ path: `${out}/reward-back.png` });

check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, travel, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
