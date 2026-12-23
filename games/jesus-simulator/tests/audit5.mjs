/**
 * Independent audit, round 5: missions that must stay completable whatever the order and whatever
 * reloads happen in between, and rewarded ads that must never double up or pay out by mistake.
 *
 *  Missions (each with a save + reload in the middle):
 *   - The Centurion's Servant: Philo healed BEFORE reaching the headquarters still completes; the
 *     healed flag survives a reload; healed before the mission → sick again on accept, and still sick
 *     after a reload;
 *   - The Wedding Wine: jars turned before reaching the feast still completes;
 *   - Bread for the Caravan: each traveller counts once, also across a reload;
 *   - Fishers of Men / The Wandering Donkey with twelve followers already: Simon and Bartholomew still
 *     join (the newest tag-along goes home), the group stays at twelve, a save while riding keeps the
 *     donkey beside you; an old save with a finished mission but no disciple gets the disciple back.
 *  Ads (SDK test doubles):
 *   - one request at a time from the moment of the request (adStarted comes late);
 *   - late / duplicate callbacks after the request ended are ignored (no reward, no stuck "ad" screen);
 *   - an ad blocker detected late, or an adError with an adblock code, locks Fast Travel in the open map;
 *   - a failed ad during a mission changes nothing in the mission.
 * Usage: node tests/audit5.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/audit5';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];

/**
 * SDK double. mode:
 *  none      no ads at all (mission runs)
 *  slow      adStarted after 0.6 s, adFinished after 1 s
 *  late      adError at once, THEN adStarted + adFinished (twice) arrive late
 *  dup       adStarted, adFinished, adFinished again, adStarted again
 *  error     adStarted, then adError (code other)
 *  lateblock hasAdblock answers true only later, while the map is open
 *  codeblock hasAdblock says no, but every ad fails with adError code 'adblock'
 *  blockduring hasAdblock answers only when the test says so; the travel ad starts, the ad blocker
 *              is found while it plays, then the ad fails (no code)
 *  latefalse   hasAdblock answers "no" only later, after a rewarded ad already failed with code 'adblock'
 */
async function open(mode, { fresh = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${mode}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${mode}] ${e.stack || e.message}`));
  await page.addInitScript((m) => {
    const calls = [];
    window.__sdkCalls = calls;
    const later = (ms, fn) => setTimeout(fn, ms);
    window.__PLATFORM_SDK__ = {
      environment: m === 'none' ? 'disabled' : 'crazygames',
      init: async () => {},
      game: { settings: { muteAudio: false }, loadingStart() {}, loadingStop() {}, gameplayStart() { calls.push('gameplayStart'); }, gameplayStop() { calls.push('gameplayStop'); }, happytime() {}, addSettingsChangeListener() {} },
      ad: {
        // lateblock: the answer comes only when the test says so (long after the loading screen)
        hasAdblock: () => (m === 'lateblock' || m === 'blockduring' || m === 'latefalse' ? new Promise((r) => { window.__adblockAnswer = r; }) : Promise.resolve(false)),
        requestAd: (type, cb) => {
          calls.push(`ad:${type}`);
          if (m === 'slow') { later(600, () => cb.adStarted?.()); later(1000, () => cb.adFinished?.()); }
          else if (m === 'late') { later(30, () => cb.adError?.({ code: 'other' })); later(120, () => cb.adStarted?.()); later(200, () => cb.adFinished?.()); later(260, () => cb.adFinished?.()); }
          else if (m === 'dup') { later(20, () => cb.adStarted?.()); later(200, () => cb.adFinished?.()); later(260, () => cb.adFinished?.()); later(320, () => cb.adStarted?.()); later(380, () => cb.adFinished?.()); }
          else if (m === 'error') { later(20, () => cb.adStarted?.()); later(250, () => cb.adError?.({ code: 'other' })); }
          else if ((m === 'codeblock' || m === 'latefalse') && type === 'rewarded') later(30, () => cb.adError?.({ code: 'adblock' }));
          else if (m === 'blockduring') { later(20, () => cb.adStarted?.()); later(150, () => window.__adblockAnswer?.(true)); later(300, () => cb.adError?.({ code: 'other' })); }
          else { later(20, () => cb.adStarted?.()); later(200, () => cb.adFinished?.()); }
        },
      },
      data: { getItem: (k) => localStorage.getItem(`__t.${k}`), setItem: (k, v) => localStorage.setItem(`__t.${k}`, v), removeItem: (k) => localStorage.removeItem(`__t.${k}`) },
    };
  }, mode);
  await page.goto(url);
  await start(page, fresh);
  return { ctx, page };
}

async function start(page, fresh) {
  await page.waitForSelector('#menu:not([hidden])');
  if (fresh && await page.$('#btn-new:not([hidden])')) {
    await page.click('#btn-new');
    if (await page.$('#btn-new-confirm')) await page.click('#btn-new-confirm').catch(() => {});
  } else await page.click('#btn-play');
  await page.waitForFunction(() => window.__JESUS_SIM__?.session?.screen === 'playing' || window.__JESUS_SIM__?.session?.screen === 'ad');
  await page.waitForFunction(() => window.__JESUS_SIM__.session.screen === 'playing');
  // the break ad of "Continue" / "New game" first, then a clean call log
  await page.waitForFunction(() => !window.__JESUS_SIM__.session.platform.adBusy);
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__sdkCalls.splice(0));
  await page.evaluate(() => {
    const S = window.__JESUS_SIM__.session;
    S.romans.setActive(false);
    S.suppressLockPause = true;
    S.unlockAllForTest();
    // simulate, then let a few real frames run (missions check positions in the frame update)
    window.__tick = async (sec) => {
      S.simulate(sec);
      for (let i = 0; i < 3; i += 1) await new Promise((r) => requestAnimationFrame(r));
      if (S.screen === 'break') S.closeBreak(); // "mission complete" cards: continue at once
    };
    for (const id of ['landmark.town-well', 'landmark.market', 'landmark.synagogue', 'landmark.galilee-shore']) S.worldState.discovered.add(id);
  });
}

/** Save, reload the page and press Continue. */
async function reload(page) {
  await page.evaluate(() => window.__JESUS_SIM__.session.saveGame());
  await page.reload();
  await start(page, false);
}

const S = (page, fn, arg) => page.evaluate(fn, arg);
const mstate = (page, id) => S(page, async (i) => ({ ...window.__JESUS_SIM__.session.missions.state[i] }), id);
/** Stand on the current step's marker and let a moment pass. */
const goToMarker = (page, id) => S(page, async (i) => {
  const s = window.__JESUS_SIM__.session;
  const at = s.missions.markerOf(i);
  s.player.teleport(at.x, window.__JESUS_SIM__.terrainHeight(at.x, at.z) + 0.3, at.z, 0);
  await window.__tick(0.4);
  return { ...s.missions.state[i] };
}, id);
const healPhilo = (page) => S(page, async () => {
  const s = window.__JESUS_SIM__.session;
  const philo = s.npcs.byId.get('npc.philo');
  const res = s.miracles.castHeal({ ref: philo });
  s.bus.emit('miracle:cast', { entityId: 'player.local', miracleId: 'miracle.healing-touch', targetId: 'npc.philo', ...(res?.event || {}) });
  await window.__tick(0.1);
  return { injured: !!philo.injured, flag: !!(s.flags['healed.npc.philo'] || s.npcs.flags['healed.npc.philo']) };
});
const philoState = (page) => S(page, async () => { const s = window.__JESUS_SIM__.session; return { injured: !!s.npcs.byId.get('npc.philo').injured, flag: !!(s.flags['healed.npc.philo'] || s.npcs.flags['healed.npc.philo']) }; });
const feed = (page, i) => S(page, async (k) => {
  const s = window.__JESUS_SIM__.session;
  const n = s.npcs.byId.get(`npc.traveller.${k}`);
  const copy = s.world.propSystem.spawnCopy('bread', n.pos.x, n.pos.y + 0.5, n.pos.z, s.simTime || 0);
  const first = n.def.hungry && !n.fed;
  n.fed = true; // exactly what a traveller does when he reaches a loaf
  s.bus.emit('npc:fetched', { entityId: n.id, copy, hungry: first });
  return { ...s.missions.state['mission.caravan'] };
}, i);

// ---------------------------------------------------------------- missions
{
  const { ctx, page } = await open('none');

  // Centurion: heal Philo on the way in (before the "reach" step is done), reload in the middle
  await S(page, async () => window.__JESUS_SIM__.session.missions.accept('mission.centurion'));
  const early = await healPhilo(page);
  const c0 = await mstate(page, 'mission.centurion');
  await reload(page);
  const afterReload = await philoState(page);
  const c1 = await mstate(page, 'mission.centurion');
  const c2 = await goToMarker(page, 'mission.centurion');
  await S(page, async () => { const s = window.__JESUS_SIM__.session; s.missions.talked('roman.gaius'); await window.__tick(0.1); });
  const c3 = await mstate(page, 'mission.centurion');
  check('Centurion: Philo healed before reaching the HQ — flag survives a reload, the heal step counts, mission completes',
    !early.injured && early.flag && c0.step === 0 && !afterReload.injured && afterReload.flag && c1.step === 0 && c1.status === 'active' && c2.step === 2 && c3.status === 'done',
    JSON.stringify({ early, c0, afterReload, c1, c2, c3 }));

  // Wedding: jars turned to wine on the way, before reaching the feast
  await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    s.missions.accept('mission.wedding');
    const jars = s.world.waterTargets.find((w) => w.id === 'water.wedding');
    jars.target = 1; jars.wineUntil = s.miracles.time + 300;
    s.bus.emit('miracle:cast', { entityId: 'player.local', miracleId: 'miracle.water-to-wine', targetId: 'water.wedding', target: 'water.wedding' });
  });
  const w0 = await mstate(page, 'mission.wedding');
  const w1 = await goToMarker(page, 'mission.wedding');
  await reload(page);
  const w2 = await mstate(page, 'mission.wedding');
  await S(page, async () => { const s = window.__JESUS_SIM__.session; s.missions.talked('npc.groom'); await window.__tick(0.1); });
  const w3 = await mstate(page, 'mission.wedding');
  check('Wedding: wine before reaching the feast still completes (and survives a reload on the last step)', w0.step === 0 && w1.step === 2 && w2.step === 2 && w3.status === 'done', JSON.stringify({ w0, w1, w2, w3 }));

  // Caravan: three fed, one fed twice, reload, the same three again, then the other three
  await S(page, async () => window.__JESUS_SIM__.session.missions.accept('mission.caravan'));
  await feed(page, 0); await feed(page, 1); await feed(page, 1); const k0 = await feed(page, 2);
  await reload(page);
  const k1 = await S(page, async () => { const s = window.__JESUS_SIM__.session; return { ...s.missions.state['mission.caravan'], fed: s.npcs.npcs.filter((n) => n.def.hungry && n.fed).map((n) => n.id) }; });
  await feed(page, 0); await feed(page, 1); const k2 = await feed(page, 2);
  await feed(page, 3); await feed(page, 4);
  const k3 = await feed(page, 5);
  await S(page, async () => { const s = window.__JESUS_SIM__.session; s.missions.talked('npc.hiram'); await window.__tick(0.1); });
  const k4 = await mstate(page, 'mission.caravan');
  check('Caravan: each traveller counts once, also after a reload (3 → reload 3 → same three again 3 → 6 → done)',
    k0.progress === 3 && k1.progress === 3 && k1.fed.length === 3 && k2.progress === 3 && k2.step === 0 && k3.step === 1 && k4.status === 'done', JSON.stringify({ k0, k1, k2, k3, k4 }));

  // Philo healed BEFORE the mission: sick again on accept, and still sick after a reload
  const fresh = await open('none');
  const p2 = fresh.page;
  await healPhilo(p2);
  await reload(p2);
  const pre = await philoState(p2);
  await S(p2, async () => window.__JESUS_SIM__.session.missions.accept('mission.centurion'));
  const onAccept = await philoState(p2);
  await reload(p2);
  const afterAccept = await philoState(p2);
  const step0 = await goToMarker(p2, 'mission.centurion');
  await healPhilo(p2);
  const step1 = await mstate(p2, 'mission.centurion');
  check('Centurion: Philo healed before accepting → sick again on accept, still sick after a reload, then the heal counts',
    !pre.injured && pre.flag && onAccept.injured && !onAccept.flag && afterAccept.injured && !afterAccept.flag && step0.step === 1 && step1.step === 2,
    JSON.stringify({ pre, onAccept, afterAccept, step0, step1 }));
  await fresh.ctx.close();

  // Twelve followers already, then Simon and Bartholomew
  await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    // anyone who can be invited (the townsfolk first, then the other grown-ups), until there are twelve
    const keep = new Set(['npc.simon', 'npc.bartholomew', 'npc.mary', 'npc.joseph']);
    const pool = s.npcs.npcs.filter((n) => !n.follower && !n.hidden && !n.def.kid && !n.def.post && !keep.has(n.id)).sort((a, b) => (b.def.generic ? 1 : 0) - (a.def.generic ? 1 : 0));
    for (const n of pool) { if (s.npcs.followers().length >= 12) break; s.recruitFollower(n, 'invite'); }
  });
  const full = await S(page, async () => window.__JESUS_SIM__.session.npcs.followers().length);
  const simon = await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    const newest = s.followerToSendHome?.()?.id;
    s.missions.accept('mission.fishers');
    s.missions.advance('mission.fishers');
    s.missions.advance('mission.fishers');
    s.missions.talked('npc.simon');
    await window.__tick(0.2);
    const f = s.npcs.followers();
    return { done: s.missions.state['mission.fishers'].status, n: f.length, simon: f.some((x) => x.id === 'npc.simon'), newestLeft: !f.some((x) => x.id === newest) };
  });
  await reload(page);
  const simonAfter = await S(page, async () => { const f = window.__JESUS_SIM__.session.npcs.followers(); return { n: f.length, simon: f.some((x) => x.id === 'npc.simon') }; });
  check('Fishers with twelve followers: Simon joins, the newest tag-along goes home, still twelve (also after a reload)',
    full === 12 && simon.done === 'done' && simon.n === 12 && simon.simon && simon.newestLeft && simonAfter.n === 12 && simonAfter.simon, JSON.stringify({ full, simon, simonAfter }));

  // Donkey: find her, save while riding, reload: she is beside you, not back at the farm
  const d0 = await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    s.missions.accept('mission.donkey');
    await window.__tick(0.2);
    const v = s.vehicles.byId.get('vehicle.donkey.farm');
    s.player.teleport(v.pos.x + 1.5, window.__JESUS_SIM__.terrainHeight(v.pos.x + 1.5, v.pos.z) + 0.3, v.pos.z, 0);
    await window.__tick(0.4);
    s.mountForTest('vehicle.donkey.farm');
    await window.__tick(0.2);
    return { ...s.missions.state['mission.donkey'], riding: s.vehicles.ridden?.id ?? null };
  });
  await reload(page);
  const d1 = await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    const v = s.vehicles.byId.get('vehicle.donkey.farm');
    const p = s.playerState.position;
    return { ...s.missions.state['mission.donkey'], gap: +Math.hypot(v.pos.x - p.x, v.pos.z - p.z).toFixed(1), z: +v.pos.z.toFixed(1) };
  });
  const d2 = await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    s.mountForTest('vehicle.donkey.farm');
    const farm = s.missions.defs.find((m) => m.id === 'mission.donkey').steps[1];
    s.vehicles.place(s.vehicles.ridden, farm.x + 2, farm.z + 2, 0);
    await window.__tick(0.4);
    s.vehicles.dismount(s.player, s.playerState, { force: true, reason: 'test' });
    s.missions.talked('npc.bartholomew');
    await window.__tick(0.2);
    const f = s.npcs.followers();
    return { ...s.missions.state['mission.donkey'], n: f.length, bart: f.some((x) => x.id === 'npc.bartholomew'), simon: f.some((x) => x.id === 'npc.simon') };
  });
  check('Donkey: a save while riding keeps her beside you; with twelve followers Bartholomew still joins (Simon stays)',
    d0.step === 1 && d0.riding === 'vehicle.donkey.farm' && d1.step === 1 && d1.gap < 4.5 && d1.z > 60 && d2.status === 'done' && d2.n === 12 && d2.bart && d2.simon, JSON.stringify({ d0, d1, d2 }));

  // an older save: Fishers done but Simon missing, twelve others following → Simon is back in the group
  const legacy = await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    const simon = s.npcs.byId.get('npc.simon');
    if (s.npcs.release) s.npcs.release(simon); else simon.follower = null;
    const extra = s.npcs.npcs.find((n) => !n.follower && !n.hidden && !n.def.kid && !n.def.post && !['npc.simon', 'npc.mary', 'npc.joseph'].includes(n.id));
    s.npcs.recruit(extra);
    return s.npcs.followers().length;
  });
  await reload(page);
  const legacyAfter = await S(page, async () => { const f = window.__JESUS_SIM__.session.npcs.followers(); return { n: f.length, simon: f.some((x) => x.id === 'npc.simon'), bart: f.some((x) => x.id === 'npc.bartholomew') }; });
  check('A save with a finished mission but no disciple: the disciple is back after loading, group still twelve', legacy === 12 && legacyAfter.n === 12 && legacyAfter.simon && legacyAfter.bart, JSON.stringify({ legacy, legacyAfter }));
  await ctx.close();
}

// ---------------------------------------------------------------- ads
async function adCase(mode, fn) {
  const { ctx, page } = await open(mode);
  const r = await page.evaluate(fn);
  await ctx.close();
  return r;
}

{
  const r = await adCase('slow', async () => {
    const s = window.__JESUS_SIM__.session;
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    const f0 = s.playerState.faith;
    const a = s.rewardedFaith();
    const b = s.rewardedFaith(); // a double click before adStarted
    const c = s.fastTravel('landmark.market');
    const d = s.maybeMidgame('test');
    const busyAtOnce = s.platform.adBusy;
    const res = await Promise.all([a, b, c, d]);
    await new Promise((r) => setTimeout(r, 300));
    return { res, busyAtOnce, asked: window.__sdkCalls.filter((x) => x.startsWith('ad:')).length, gained: s.playerState.faith - f0, screen: s.screen, busyAfter: s.platform.adBusy };
  });
  check('One ad at a time from the request itself (adStarted late): one request, one reward', r.busyAtOnce && r.asked === 1 && r.res[0] === 'shown' && r.res.slice(1).every((x) => x !== 'shown' && x !== 'travelled') && r.gained === 10 && r.screen === 'playing' && !r.busyAfter, JSON.stringify(r));
}
{
  const r = await adCase('late', async () => {
    const s = window.__JESUS_SIM__.session;
    s.missions.accept('mission.wedding');
    const before = JSON.stringify(s.missions.state['mission.wedding']);
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    const f0 = s.playerState.faith;
    const p0 = { x: s.playerState.position.x, z: s.playerState.position.z };
    const faith = await s.rewardedFaith();
    const travel = await s.fastTravel('landmark.market');
    await new Promise((r) => setTimeout(r, 600)); // the late adStarted / adFinished arrive now
    return {
      faith, travel, gained: s.playerState.faith - f0, moved: +Math.hypot(s.playerState.position.x - p0.x, s.playerState.position.z - p0.z).toFixed(2),
      screen: s.screen, playing: s.platform.adPlaying, busy: s.platform.adBusy, mission: JSON.stringify(s.missions.state['mission.wedding']) === before,
      stops: window.__sdkCalls.filter((x) => x === 'gameplayStop').length,
    };
  });
  check('Late callbacks after an adError are ignored: no reward, no trip, no stuck ad screen, mission untouched', /^error/.test(r.faith) && /^error/.test(r.travel) && r.gained === 0 && r.moved < 0.5 && r.screen === 'playing' && !r.playing && !r.busy && r.mission, JSON.stringify(r));
}
{
  const r = await adCase('dup', async () => {
    const s = window.__JESUS_SIM__.session;
    const f0 = s.playerState.faith;
    const faith = await s.rewardedFaith();
    await new Promise((r) => setTimeout(r, 600));
    return { faith, gained: s.playerState.faith - f0, screen: s.screen, playing: s.platform.adPlaying, busy: s.platform.adBusy };
  });
  check('Duplicate adFinished / adStarted after the end: rewarded once, game not stuck in the ad screen', r.faith === 'shown' && r.gained === 10 && r.screen === 'playing' && !r.playing && !r.busy, JSON.stringify(r));
}
{
  const r = await adCase('error', async () => {
    const s = window.__JESUS_SIM__.session;
    s.missions.accept('mission.caravan');
    const before = JSON.stringify(s.missions.state['mission.caravan']);
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    const f0 = s.playerState.faith;
    const res = [await s.rewardedFaith(), await s.fastTravel('landmark.market')];
    return { res, gained: s.playerState.faith - f0, mission: JSON.stringify(s.missions.state['mission.caravan']) === before, screen: s.screen };
  });
  check('Failed ads during a mission: no reward, the mission is unchanged', r.res.every((x) => /^error/.test(x)) && r.gained === 0 && r.mission && r.screen === 'playing', JSON.stringify(r));
}
{
  const { ctx, page } = await open('lateblock');
  const before = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    await window.__tick(0.1);
    s.openMap();
    await new Promise((r) => setTimeout(r, 50));
    const b = document.querySelector('[data-travel="landmark.market"]');
    return { adblock: s.platform.adblock, disabled: b?.disabled, text: b?.textContent };
  });
  await page.evaluate(() => window.__adblockAnswer(true));
  await page.waitForFunction(() => window.__JESUS_SIM__.session.platform.adblock === true, null, { timeout: 15000 });
  await page.waitForTimeout(200);
  const after = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    const b = document.querySelector('[data-travel="landmark.market"]');
    const res = await s.fastTravel('landmark.market');
    return { disabled: b?.disabled, text: b?.textContent, note: document.querySelector('#travel .travel-note.warn')?.textContent || '', res, ads: window.__sdkCalls.filter((x) => x.startsWith('ad:')).length };
  });
  await page.screenshot({ path: `${out}/late-adblock-map.png` });
  await ctx.close();
  check('Ad blocker detected late: the open map locks Fast Travel and asks to turn it off', !before.adblock && !before.disabled && after.disabled && /ad blocker/i.test(after.text) && /turn off your ad blocker/i.test(after.note) && after.res === 'adblock' && after.ads === 0, JSON.stringify({ before, after }));
}
{
  const { ctx, page } = await open('codeblock');
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    await window.__tick(0.1);
    s.openMap();
    await new Promise((r) => setTimeout(r, 50));
    const p0 = { x: s.playerState.position.x, z: s.playerState.position.z };
    const res = await s.fastTravel('landmark.market');
    await new Promise((r) => setTimeout(r, 100));
    const b = document.querySelector('[data-travel="landmark.market"]');
    const second = await s.fastTravel('landmark.market');
    s.closeMap();
    s.pause();
    const card = !!document.querySelector('#btn-rewarded');
    s.resume();
    return { res, second, adblock: s.platform.adblock, disabled: b?.disabled, text: b?.textContent, moved: +Math.hypot(s.playerState.position.x - p0.x, s.playerState.position.z - p0.z).toFixed(2), ads: window.__sdkCalls.filter((x) => x.startsWith('ad:')).length, card };
  });
  await ctx.close();
  check('adError with an adblock code: no trip, Fast Travel locked in the open map, no more ad requests, no Faith video card', /^error/.test(r.res) && r.second === 'adblock' && r.adblock && r.disabled && /ad blocker/i.test(r.text) && r.moved < 0.5 && r.ads === 1 && !r.card, JSON.stringify(r));
}

{
  // the ad blocker is found while the travel ad is playing: the map redraws once the ad is over
  const { ctx, page } = await open('blockduring');
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    await window.__tick(0.1);
    s.openMap();
    await new Promise((res) => setTimeout(res, 50));
    const before = document.querySelector('[data-travel="landmark.market"]')?.disabled;
    const p0 = { x: s.playerState.position.x, z: s.playerState.position.z };
    const res = await s.fastTravel('landmark.market');
    await new Promise((x) => setTimeout(x, 50));
    const b = document.querySelector('[data-travel="landmark.market"]');
    const second = await s.fastTravel('landmark.market');
    return { before, res, second, screen: s.screen, adblock: s.platform.adblock, disabled: b?.disabled, text: b?.textContent, note: document.querySelector('#travel .travel-note.warn')?.textContent || '', moved: +Math.hypot(s.playerState.position.x - p0.x, s.playerState.position.z - p0.z).toFixed(2), ads: window.__sdkCalls.filter((x) => x.startsWith('ad:')).length };
  });
  await page.screenshot({ path: `${out}/adblock-during-ad-map.png` });
  await ctx.close();
  check('Ad blocker found during the travel ad: the map redraws after it with Fast Travel locked', r.before === false && /^error/.test(r.res) && r.second === 'adblock' && r.screen === 'map' && r.adblock && r.disabled && /ad blocker/i.test(r.text) && /turn off your ad blocker/i.test(r.note) && r.moved < 0.5 && r.ads === 1, JSON.stringify(r));
}
{
  // an ad already failed with an adblock code: a late "no ad blocker" from hasAdblock does not undo it
  const { ctx, page } = await open('latefalse');
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    await window.__tick(0.1);
    s.openMap();
    await new Promise((res) => setTimeout(res, 50));
    const res = await s.fastTravel('landmark.market');
    const confirmed = s.platform.adblock;
    window.__adblockAnswer(false);
    await new Promise((x) => setTimeout(x, 200));
    const b = document.querySelector('[data-travel="landmark.market"]');
    const second = await s.fastTravel('landmark.market');
    return { res, confirmed, adblock: s.platform.adblock, disabled: b?.disabled, text: b?.textContent, second, ads: window.__sdkCalls.filter((x) => x.startsWith('ad:')).length };
  });
  await ctx.close();
  check('A late "no ad blocker" answer never overrides an adblock ad error', /^error/.test(r.res) && r.confirmed && r.adblock && r.disabled && /ad blocker/i.test(r.text) && r.second === 'adblock' && r.ads === 1, JSON.stringify(r));
}
{
  // Philo still sick but with healed flags left over in both copies: accepting clears both and keeps the fever
  const { ctx, page } = await open('none');
  const pre = await S(page, async () => {
    const s = window.__JESUS_SIM__.session;
    s.flags['healed.npc.philo'] = true;
    s.npcs.flags['healed.npc.philo'] = true;
    return { injured: !!s.npcs.byId.get('npc.philo').injured, flag: true };
  });
  await S(page, async () => window.__JESUS_SIM__.session.missions.accept('mission.centurion'));
  const onAccept = await S(page, async () => { const s = window.__JESUS_SIM__.session; const n = s.npcs.byId.get('npc.philo'); return { injured: n.injured?.kind || null, a: !!s.flags['healed.npc.philo'], b: !!s.npcs.flags['healed.npc.philo'] }; });
  await reload(page);
  const afterReload = await philoState(page);
  const step0 = await goToMarker(page, 'mission.centurion');
  await healPhilo(page);
  const step1 = await mstate(page, 'mission.centurion');
  await ctx.close();
  check('Centurion: accepting clears both healed flags whatever Philo\'s health, the fever stays, then the heal counts',
    pre.injured && onAccept.injured === 'fever' && !onAccept.a && !onAccept.b && afterReload.injured && !afterReload.flag && step0.step === 1 && step1.step === 2,
    JSON.stringify({ pre, onAccept, afterReload, step0, step1 }));
}

check('No console or page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ url, results, errors }, null, 2));
const passed = results.filter((r) => r.ok).length;
console.log(`${passed}/${results.length} passed`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
