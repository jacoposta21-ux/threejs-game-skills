// Meta progression check: levels and XP, daily challenge (rollover, completion, streak),
// level-locked gear, and the first-time hints. node tools/qa/metacheck.mjs [outDir] [baseUrl]
import { chromium } from 'playwright';
import fs from 'node:fs';
const out = process.argv[2] ?? null;
const base = process.argv[3] ?? 'http://127.0.0.1:5188/?qa=1';
if (out) fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base);
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.phase === 'lobby', null, { timeout: 120000 });

const res = await page.evaluate(async () => {
  const M = await import('/src/game/Meta.js');
  const r = {};
  // Levels.
  r.levels = [0, 2999, 3000, 7500, 20000].map((xp) => `${xp}->L${M.levelFor(xp).level}`);
  // Daily: deterministic per day, completes once, streak across consecutive days.
  const d = { xp: 0, streak: 0, lastDailyDone: null, daily: null };
  const day1 = '2026-12-01';
  const day2 = '2026-12-02';
  const day4 = '2026-12-04';
  r.sameDaySame = M.challengeFor(day1).id === M.challengeFor(day1).id;
  r.week = Array.from({ length: 7 }, (_, i) => M.challengeFor(`2026-12-0${i + 1}`).id);
  const big = { goals: 9, aerialGoals: 3, tricks: 30, flair: 9, nutmegs: 5, slideWins: 5, maxCombo: 6, style: 20000, gbGoals: 2, wins: 1, cleanWins: 1 };
  const complete = (day) => {
    const c = M.challengeFor(day);
    return M.applyDaily(d, { ...big, court: c.court ?? 'brazil', mode: c.mode ?? 'quick' }, day);
  };
  r.day1 = [complete(day1), complete(day1), d.streak, d.xp];
  r.day2 = [complete(day2), d.streak];
  M.dailyState(d, day4);
  r.day4StreakAfterGap = d.streak;
  // Partial cumulative progress.
  const p = { xp: 0, streak: 0, lastDailyDone: null, daily: null };
  const cum = ['tricks10', 'nutmeg2', 'slide3', 'win2', 'flair5'];
  let cday = null;
  for (let i = 1; i < 400 && !cday; i += 1) {
    const dd = new Date(Date.UTC(2027, 0, i));
    const s = `${dd.getUTCFullYear()}-${String(dd.getUTCMonth() + 1).padStart(2, '0')}-${String(dd.getUTCDate()).padStart(2, '0')}`;
    if (cum.includes(M.challengeFor(s).id)) cday = s;
  }
  const c = M.challengeFor(cday);
  M.applyDaily(p, { [c.metric]: 1, court: 'brazil', mode: 'quick' }, cday);
  M.applyDaily(p, { [c.metric]: 1, court: 'brazil', mode: 'quick' }, cday);
  r.cumulative = { id: c.id, progress: p.daily.progress, target: c.target, done: p.daily.done };
  return r;
});
console.log(JSON.stringify(res));

// A real match end: XP, level up, daily, gear unlock rows on the results screen.
const game = await page.evaluate(() => {
  const g = window.__RUA10__;
  const h = window.__THREE_GAME_TEST_HOOKS__;
  h.setPausedForScreenshot(true);
  g.progress.update((d) => { d.xp = 2800; d.boots = 'team'; });
  g.startMode('quick');
  h.simulate(4.5, {});
  g.addStyle(4000, 'TEST', g.human.p.position.clone());
  g.timeLeft = 0.05;
  h.simulate(3.5, {});
  const rows = [...document.querySelectorAll('#final-stats > *')].map((e) => e.textContent);
  return { level: g.metaResult, rows: rows.filter((_, i) => i < 8) };
});
console.log(JSON.stringify(game));
if (out) await page.screenshot({ path: `${out}/results.png` });

// Gear: GOLD boots open at level 2, applied to the home side.
const gear = await page.evaluate(() => {
  const g = window.__RUA10__;
  g.quitToMenu();
  g.setCosmetic('boots', 'gold');
  g.setCosmetic('celebration', 'dance'); // level 7: refused
  const u = g.allPlayers.home[0].p.character.material.userData.uniforms.uShoes.value;
  return { boots: g.progress.data.boots, celebration: g.progress.data.celebration, shoe: `#${u.getHexString()}` };
});
console.log(JSON.stringify(gear));
await page.evaluate(() => window.__RUA10__.renderMeta());
if (out) await page.screenshot({ path: `${out}/menu.png` });
await page.evaluate(() => { const m = window.__RUA10__.menus; m.pendingMode = 'quick'; m.renderTeams(); m.open('teams'); });
await page.waitForTimeout(500);
if (out) await page.screenshot({ path: `${out}/teams.png` });

// Hints: fresh profile, free play — they appear once each, in context.
const hints = await page.evaluate(() => {
  const g = window.__RUA10__;
  const h = window.__THREE_GAME_TEST_HOOKS__;
  g.progress.update((d) => { d.hints = []; });
  g.closeLobbyMenu();
  const shown = [];
  const step = (secs, it) => {
    for (let t = 0; t < secs; t += 1 / 20) {
      h.simulate(1 / 20, it);
      g.hints.update(1 / 20, g.hintState(1 / 20), false);
      const cur = g.hints.current?.def.id;
      if (cur && shown.at(-1) !== cur) shown.push(cur);
    }
  };
  step(3.5, {}); // idle → move hint
  // Run toward the far goal (-X) from the other end, ball at the feet.
  const toward = (wx, wz, k = 1) => { const y = g.cameraRig.yaw; return { moveX: (-Math.cos(y) * wx + Math.sin(y) * wz) * k, moveY: (Math.sin(y) * wx + Math.cos(y) * wz) * k }; };
  g.human.p.teleport(12, 0, -Math.PI / 2);
  g.ball.placeAt(11.5, 0.11, 0);
  step(7, toward(-1, 0)); // running with the ball → sprint hint
  g.human.p.teleport(8, 0, -Math.PI / 2);
  g.ball.placeAt(7.5, 0.11, 0);
  step(10, toward(-1, 0.15, 0.3)); // long on the ball → skill hint
  return { shown, saved: g.progress.data.hints };
});
console.log(JSON.stringify(hints));
if (out) await page.screenshot({ path: `${out}/hint.png` });
console.log('errors', JSON.stringify(errors));
await browser.close();
