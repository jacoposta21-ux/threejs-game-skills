/**
 * CrazyGames review, round 4:
 *  - fast travel: no ad (and no trip) to the place you are already at; a notice instead;
 *  - a rewarded ad that ends in adError (even after it started) gives no reward;
 *  - with an ad blocker, fast travel is locked and the buttons ask to turn the blocker off;
 *  - "Press Q to use" next to the 1–6 miracle bar (keyboard players);
 *  - accepting a mission resets what was done before it was asked for: the wedding jars turn back to
 *    water, the centurion's servant is sick again, the caravan travellers are hungry again.
 * SDK test doubles: normal ads (0.3 s), ads that start then fail, and an ad blocker.
 * Usage: node tests/review4.mjs [url] [outDir]
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4188/?menu=1';
const out = process.argv[3] || 'artifacts/review4';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };
const errors = [];

/** mode: 'ok' | 'error' (adStarted then adError) | 'adblock' */
async function open(mode) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${mode}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${mode}] ${e.stack || e.message}`));
  await page.addInitScript((m) => {
    const calls = [];
    window.__sdkCalls = calls;
    window.__PLATFORM_SDK__ = {
      environment: 'crazygames',
      init: async () => {},
      game: { settings: { muteAudio: false }, loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {}, addSettingsChangeListener() {} },
      ad: {
        hasAdblock: () => Promise.resolve(m === 'adblock'),
        requestAd: (type, cb) => {
          calls.push(`ad:${type}`);
          if (m === 'adblock') { setTimeout(() => cb.adError?.({ code: 'adblocker' }), 20); return; }
          setTimeout(() => cb.adStarted?.(), 20);
          if (m === 'error') setTimeout(() => cb.adError?.({ code: 'other' }), 300);
          else setTimeout(() => cb.adFinished?.(), 300);
        },
      },
      data: { getItem: (k) => localStorage.getItem(`__t.${k}`), setItem: (k, v) => localStorage.setItem(`__t.${k}`, v), removeItem: (k) => localStorage.removeItem(`__t.${k}`) },
    };
  }, mode);
  await page.goto(url);
  await page.waitForSelector('#menu:not([hidden])');
  await page.click('#btn-play');
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing' || window.__THREE_GAME_DIAGNOSTICS__?.screen === 'ad');
  await page.waitForFunction(() => window.__JESUS_SIM__.session.screen === 'playing');
  await page.evaluate(() => {
    const s = window.__JESUS_SIM__.session;
    s.romans.setActive(false);
    s.suppressLockPause = true;
    for (const id of ['landmark.town-well', 'landmark.market', 'landmark.synagogue', 'landmark.galilee-shore']) s.worldState.discovered.add(id);
  });
  return { ctx, page };
}
const ads = (page) => page.evaluate(() => window.__sdkCalls.filter((c) => c.startsWith('ad:')));
const toastText = (page) => page.evaluate(() => [...document.querySelectorAll('#toasts > *, .toast')].map((t) => t.textContent.trim()).join(' | '));

// ---- 1. normal ads: already here → no ad, a notice; elsewhere → ad, then the trip
{
  const { ctx, page } = await open('ok');
  // the landmark coordinates, from the map's own list (the build has no /src): stand at the well via fast travel data
  const here = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    // put Yeshua right at the well (its position is where the map list says "here")
    let spot = null;
    for (let x = -30; x <= 30 && !spot; x += 1) for (let z = -30; z <= 30 && !spot; z += 1) {
      s.playerState.position.set(x, 0, z);
      const t = s.pauseContext().travel.find((t) => t.id === 'landmark.town-well');
      if (t.here) spot = { x, z };
    }
    s.player.teleport(spot.x, window.__JESUS_SIM__.terrainHeight(spot.x, spot.z) + 0.2, spot.z, 0);
    s.simulate(0.2);
    s.openMap();
    await new Promise((r) => setTimeout(r, 50));
    const btn = document.querySelector('[data-travel="landmark.town-well"]');
    const far = document.querySelector('[data-travel="landmark.galilee-shore"]');
    const before = window.__sdkCalls.length;
    const res = await s.fastTravel('landmark.town-well');
    return { spot, disabled: btn?.disabled, label: btn?.textContent, farEnabled: far && !far.disabled, res, adsAsked: window.__sdkCalls.length - before };
  });
  await page.screenshot({ path: `${out}/travel-here.png` });
  const t1 = await toastText(page);
  check('Fast travel to the place you are at: button disabled ("You\'re already here"), no ad, a notice', here.disabled && /already here/i.test(here.label) && here.farEnabled && here.res === 'here' && here.adsAsked === 0 && /already in or near this area/i.test(t1),
    JSON.stringify({ ...here, toast: t1.slice(0, 120) }));
  const away = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    const res = await s.fastTravel('landmark.galilee-shore');
    const p = s.playerState.position;
    return { res, x: +p.x.toFixed(1), z: +p.z.toFixed(1), ads: window.__sdkCalls.filter((c) => c === 'ad:rewarded').length };
  });
  check('Fast travel elsewhere: a rewarded ad, then the trip', away.res === 'travelled' && away.ads === 1 && away.x > 60, JSON.stringify(away));
  // the controls hint by the miracle bar
  const hint = await page.evaluate(() => { const h = document.querySelector('#skill-hint'); const r = h?.getBoundingClientRect(); const bar = document.querySelector('#hotbar').getBoundingClientRect(); return { text: h?.textContent.replace(/\s+/g, ' ').trim(), shown: !!h && getComputedStyle(h).display !== 'none' && r.height > 0, below: r && r.top >= bar.bottom - 1 && Math.abs((r.left + r.right) / 2 - (bar.left + bar.right) / 2) < 4, size: h ? parseFloat(getComputedStyle(h).fontSize) : 0 }; });
  await page.evaluate(() => window.__JESUS_SIM__.session.closeMap?.());
  await page.screenshot({ path: `${out}/skill-hint.png` });
  check('"Press Q to use it" shown right under the 1–6 miracle bar', hint.shown && hint.below && /Press Q to use/i.test(hint.text) && /1\s*–\s*6/.test(hint.text) && hint.size >= 13, JSON.stringify(hint));

  // ---- 5. missions start from a clean slate
  const mission = await page.evaluate(() => {
    const s = window.__JESUS_SIM__.session;
    const jars = s.world.waterTargets.find((w) => w.id === 'water.wedding');
    jars.target = 1; jars.wine = 1; jars.wineUntil = s.miracles.time + 200;
    const philo = s.npcs.byId.get('npc.philo');
    s.npcs.heal(philo);
    const healedBefore = !philo.injured;
    const travellers = s.npcs.npcs.filter((n) => n.def.hungry);
    for (const n of travellers) n.fed = true;
    s.missions.accept('mission.wedding');
    s.missions.accept('mission.centurion');
    s.missions.accept('mission.caravan');
    return {
      jars: { target: jars.target, wine: jars.wine },
      philoHealedBefore: healedBefore, philoSick: !!philo.injured, flag: !!s.flags['healed.npc.philo'],
      travellers: travellers.length, hungry: travellers.filter((n) => !n.fed).length,
    };
  });
  await page.evaluate(() => { const s = window.__JESUS_SIM__.session; s.simulate(0.5); });
  const jarsLater = await page.evaluate(() => { const j = window.__JESUS_SIM__.session.world.waterTargets.find((w) => w.id === 'water.wedding'); return { target: j.target, wine: +j.wine.toFixed(2) }; });
  check('Accepting a mission resets earlier miracles: wedding wine → water, Philo sick again, travellers hungry again',
    mission.jars.target === 0 && mission.jars.wine === 0 && jarsLater.wine === 0 && mission.philoHealedBefore && mission.philoSick && !mission.flag && mission.travellers === 6 && mission.hungry === 6,
    JSON.stringify({ ...mission, jarsLater }));
  // and the wedding can still be done: turn the jars into wine now that it is asked for
  const wed = await page.evaluate(() => {
    const s = window.__JESUS_SIM__.session;
    s.missions.advance('mission.wedding'); // reached the feast
    s.bus.emit('miracle:cast', { miracleId: 'miracle.water-to-wine', target: 'water.wedding' });
    return s.missions.state['mission.wedding'];
  });
  check('The wedding still completes its wine step after the reset', wed.step === 2 && wed.status === 'active', JSON.stringify(wed));
  // riding the farm donkey when accepting "The Wandering Donkey": she still wanders off to the oasis
  const donkey = await page.evaluate(() => {
    const s = window.__JESUS_SIM__.session;
    const v = s.vehicles.byId.get('vehicle.donkey.farm');
    s.mountForTest?.('vehicle.donkey.farm');
    const riding = s.vehicles.ridden === v;
    s.missions.accept('mission.donkey');
    s.simulate(0.2);
    return { riding, ridden: s.vehicles.ridden?.id ?? null, step: s.missions.state['mission.donkey'].step, x: +v.pos.x.toFixed(1), z: +v.pos.z.toFixed(1) };
  });
  check('Accepting the donkey mission while riding her: dismounted, she goes to the oasis, step 1 not done yet', donkey.riding && donkey.ridden === null && donkey.step === 0 && donkey.z > 100, JSON.stringify(donkey));
  await ctx.close();
}

// ---- 2. an ad that starts and then errors: no reward, no trip
{
  const { ctx, page } = await open('error');
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    const f0 = s.playerState.faith;
    const faith = await s.rewardedFaith();
    const p0 = { x: s.playerState.position.x, z: s.playerState.position.z };
    const travel = await s.fastTravel('landmark.galilee-shore');
    const moved = Math.hypot(s.playerState.position.x - p0.x, s.playerState.position.z - p0.z);
    s.romans.attention.heat = 2.5;
    const mercy = await s.rewardedMercy();
    const stars = s.romans.attention.stars;
    s.romans.attention.heat = 0;
    return { faith, gained: s.playerState.faith - f0, travel, moved: +moved.toFixed(2), mercy, stars, screen: s.screen, ready: s.rewardReadyAt || 0 };
  });
  check('Rewarded ad that errors after starting: no Faith, no trip, no mercy (and no cooldown started)', /^error/.test(r.faith) && r.gained === 0 && /^error/.test(r.travel) && r.moved < 0.5 && /^error/.test(r.mercy) && r.stars >= 2 && r.screen === 'playing' && r.ready === 0, JSON.stringify(r));
  await ctx.close();
}

// ---- 3. ad blocker: fast travel locked, the buttons say why
{
  const { ctx, page } = await open('adblock');
  const r = await page.evaluate(async () => {
    const s = window.__JESUS_SIM__.session;
    s.player.teleport(-60, window.__JESUS_SIM__.terrainHeight(-60, 40) + 0.2, 40, 0);
    s.simulate(0.2);
    s.openMap();
    await new Promise((res) => setTimeout(res, 50));
    const btns = [...document.querySelectorAll('[data-travel]')];
    const note = document.querySelector('#travel .travel-note.warn')?.textContent || '';
    const p0 = { x: s.playerState.position.x, z: s.playerState.position.z };
    const before = window.__sdkCalls.length;
    const res = await s.fastTravel('landmark.market');
    return {
      adblock: !!s.platform.adblock, n: btns.length, allLocked: btns.every((b) => b.disabled && /ad blocker/i.test(b.textContent)), note,
      res, moved: +Math.hypot(s.playerState.position.x - p0.x, s.playerState.position.z - p0.z).toFixed(2), adsAsked: window.__sdkCalls.length - before,
    };
  });
  await page.screenshot({ path: `${out}/travel-adblock.png` });
  const t = await toastText(page);
  check('Ad blocker: every fast-travel button is locked with "Turn off your ad blocker"; no trip', r.adblock && r.n >= 4 && r.allLocked && /turn off your ad blocker to use fast travel/i.test(r.note) && r.res === 'adblock' && r.moved < 0.5 && r.adsAsked === 0,
    JSON.stringify({ ...r, toast: t.slice(0, 100) }));
  await ctx.close();
}

// ---- 4. touch: the keyboard hint is not shown (the miracle button sits by the bar)
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(600000);
  page.on('pageerror', (e) => errors.push(`[touch] ${e.stack || e.message}`));
  await page.goto(url.replace('?menu=1', '?menu=1&touch=1'));
  await page.waitForSelector('#menu:not([hidden])');
  await page.tap('#btn-play');
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'playing');
  const shown = await page.evaluate(() => { const h = document.querySelector('#skill-hint'); return !!h && getComputedStyle(h).display !== 'none'; });
  check('Touch: no keyboard hint under the miracle bar', !shown, `shown=${shown}`);
  await ctx.close();
}

check('No console or page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
fs.writeFileSync(`${out}/results.json`, JSON.stringify({ url, results, errors }, null, 2));
const passed = results.filter((r) => r.ok).length;
console.log(`${passed}/${results.length} passed`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
