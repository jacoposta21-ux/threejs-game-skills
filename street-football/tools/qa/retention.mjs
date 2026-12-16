// Retention flow: free play's PLAY MATCH (ENTER / button) and the new-player nudge, AUTO AI level
// (Easy first, moves with results), first win of the day, results screen with NEXT MATCH and
// the level bar, NEXT MATCH moving to the next court. Screenshots per viewport.
// node tools/qa/retention.mjs <outDir> [baseUrl]
import { chromium, devices } from 'playwright';
import fs from 'node:fs';
const out = process.argv[2] ?? 'artifacts/retention';
fs.mkdirSync(out, { recursive: true });
const base = process.argv[3] ?? 'http://127.0.0.1:5188/?qa=1';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--ignore-gpu-blocklist'] });
const views = [
  ['desktop', { viewport: { width: 1280, height: 720 } }],
  ['phone-landscape', { ...devices['iPhone 13 landscape'] }],
  ['phone-portrait', { ...devices['iPhone 13'] }],
];
const errors = [];
const fails = [];
const check = (name, ok, info) => { if (!ok) fails.push(`${name}: ${JSON.stringify(info)}`); };
const lobby = (page) => page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.phase === 'lobby', null, { timeout: 150000 });

for (const [name, opts] of views) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(base);
  await lobby(page);
  await page.waitForTimeout(600);
  // New player: the nudge after 20 s of free play (time pushed forward through the lobby clock).
  const nudge = await page.evaluate(() => {
    const g = window.__RUA10__;
    g.lobbyTime = 19.9;
    return new Promise((res) => setTimeout(() => res({
      nudged: g.lobbyNudged === true,
      pulse: document.getElementById('lobby-play-btn').classList.contains('nudge'),
      toast: document.getElementById('toast').textContent,
      level: g.aiLevel(),
      setting: g.settings.difficulty,
    }), 500));
  });
  check(`${name} nudge`, nudge.nudged && nudge.pulse && /READY/.test(nudge.toast), nudge);
  check(`${name} auto easy`, nudge.setting === 'auto' && nudge.level === 'easy', nudge);
  await page.screenshot({ path: `${out}/${name}-lobby.png` });
  const btn = await page.locator('#lobby-play-btn').boundingBox();
  const vw = opts.viewport ?? page.viewportSize();
  check(`${name} button on screen`, btn && btn.x >= 0 && btn.x + btn.width <= vw.width + 1, { btn, vw });

  // Into a match: ENTER on desktop, a tap on the button on phones.
  if (name === 'desktop') await page.keyboard.press('Enter');
  else await page.locator('#lobby-play-btn').tap({ force: true });
  await page.waitForTimeout(400);
  const started = await page.evaluate(() => {
    const g = window.__RUA10__;
    return { phase: g.phase, mode: g.modeId, keeper: g.match.teams.away.keeper.difficulty, ai: g.match.teams.away.ai.difficulty };
  });
  check(`${name} match starts`, ['countdown', 'playing'].includes(started.phase) && started.mode === 'quick' && started.keeper === 'easy' && started.ai === 'easy', started);

  // A 4-0 win at full time: first win bonus, AUTO counts it double → up to Normal.
  const res = await page.evaluate(() => {
    const g = window.__RUA10__;
    const h = window.__THREE_GAME_TEST_HOOKS__;
    h.simulate(4.2, {});
    g.score = { home: 4, away: 0 };
    const xp0 = g.progress.data.xp;
    const court0 = g.venueId;
    g.timeLeft = 0.01;
    h.simulate(0.2, {});
    return { phase: g.phase, mr: g.metaResult, xpGain: g.progress.data.xp - xp0, court0, auto: g.progress.data.autoLevel, played: g.progress.data.matchesPlayed };
  });
  check(`${name} full time`, res.phase === 'fulltime' && res.mr.firstWin && res.mr.levelChange === 'normal' && res.auto === 'normal' && res.played === 1, res);
  await page.waitForFunction(() => !document.getElementById('results').classList.contains('hidden'), null, { timeout: 15000 });
  await page.waitForTimeout(1400);
  const screen = await page.evaluate(() => ({
    next: document.getElementById('results-next-btn').textContent,
    nextShown: !document.getElementById('results-next-btn').classList.contains('hidden'),
    lv: document.getElementById('results-next').textContent,
    rows: [...document.querySelectorAll('#final-stats > span')].map((e) => e.textContent),
    overflow: (() => { const r = document.getElementById('results').getBoundingClientRect(); const el = document.getElementById('results'); return { h: r.height, scroll: el.scrollHeight, client: el.clientHeight }; })(),
  }));
  check(`${name} results`, screen.nextShown && /NEXT MATCH/.test(screen.next) && /XP to level/.test(screen.lv) && screen.rows.includes('FIRST WIN OF THE DAY') && screen.rows.includes('AI LEVEL'), screen);
  await page.screenshot({ path: `${out}/${name}-results.png` });

  // NEXT MATCH: same mode, next court.
  await page.locator('#results-next-btn').click();
  await page.waitForFunction(() => ['countdown', 'playing'].includes(window.__RUA10__.phase), null, { timeout: 20000 });
  const nx = await page.evaluate(() => ({ court: window.__RUA10__.venueId, ai: window.__RUA10__.match.teams.away.ai.difficulty, choice: window.__RUA10__.choice.court }));
  check(`${name} next court`, nx.court !== res.court0 && nx.court === nx.choice && nx.ai === 'normal', { ...nx, from: res.court0 });

  // Second match lost 0-3 then another heavy loss → back to Easy; no second first-win bonus.
  const back = await page.evaluate(() => {
    const g = window.__RUA10__;
    const h = window.__THREE_GAME_TEST_HOOKS__;
    const once = () => {
      if (g.phase === 'fulltime') g.startMatch();
      h.simulate(4.2, {});
      g.score = { home: 0, away: 3 };
      g.timeLeft = 0.01;
      h.simulate(0.2, {});
      return g.metaResult;
    };
    const a = once();
    const b = once();
    return { a, b, auto: g.progress.data.autoLevel };
  });
  check(`${name} auto down`, back.a.levelChange === null && back.b.levelChange === 'easy' && back.auto === 'easy' && !back.a.firstWin, back);

  // Main menu: the first-win line.
  const menu = await page.evaluate(() => {
    window.__RUA10__.quitToMenu();
    return document.getElementById('daily-bonus').textContent;
  });
  check(`${name} menu bonus`, /First win of the day: done/.test(menu), menu);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}-menu.png` });
  // Back in free play after a match: no more pulsing.
  const after = await page.evaluate(() => {
    window.__RUA10__.closeLobbyMenu();
    return document.getElementById('lobby-play-btn').classList.contains('nudge');
  });
  check(`${name} nudge off after first match`, after === false, after);
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify({ fails, errors }, null, 1));
process.exit(fails.length || errors.length ? 1 : 0);
