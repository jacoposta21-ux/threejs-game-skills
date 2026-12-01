// Commentary: a real goal produces the right line (opener / lead / level...), saves and
// nutmegs speak, lines do not pile up, and the caption fits each viewport.
// node tools/qa/commentary.mjs <outDir> [baseUrl]
import { chromium, devices } from 'playwright';
import fs from 'node:fs';
const out = process.argv[2] ?? 'artifacts/commentary';
fs.mkdirSync(out, { recursive: true });
const base = process.argv[3] ?? 'http://127.0.0.1:5188/?qa=1';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--ignore-gpu-blocklist'] });
const views = [
  ['desktop', { viewport: { width: 1280, height: 720 } }],
  ['phone-landscape', { ...devices['iPhone 13 landscape'] }],
  ['phone-portrait', { ...devices['iPhone 13'] }],
];
const errors = [];
for (const [name, opts] of views) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(base);
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.phase === 'lobby', null, { timeout: 150000 });
  const r = await page.evaluate(() => {
    const g = window.__RUA10__;
    const h = window.__THREE_GAME_TEST_HOOKS__;
    h.setPausedForScreenshot(true);
    g.startMode('quick');
    h.simulate(4.5, {});
    const said = [];
    const orig = g.commentary.say.bind(g.commentary);
    g.commentary.say = (kind, vars, o) => { said.push(`${kind}:${JSON.stringify(vars)}`); orig(kind, vars, o); };
    // A goal for the home No. 10 (the opener), then an away goal (the equaliser).
    const hk = g.allPlayers.home[0];
    g.ball.lastTouch = hk.p;
    g.flight.type = 'shot';
    g.ball.placeAt(-15.4, 0.3, 0.2);
    g.onGoal('home');
    const afterGoal = g.commentary.pending?.text ?? null;
    g.commentary.update(2.6);
    const shown = document.getElementById('commentary-text').textContent;
    g.commentary.update(3);
    g.commentary.update(3);
    g.ball.lastTouch = g.allPlayers.away[0].p;
    g.ball.placeAt(15.4, 0.3, 0.2);
    g.onGoal('away');
    const second = g.commentary.pending?.text ?? null;
    g.commentary.update(2.6);
    // A lower-priority line right after is held back.
    g.commentary.say('slide', { n: 'X' });
    const heldBack = g.commentary.pending == null;
    return { said, afterGoal, shown, second, heldBack, score: `${g.score.home}-${g.score.away}` };
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}.png` });
  const box = await page.evaluate(() => {
    const b = document.getElementById('commentary').getBoundingClientRect();
    const s = document.getElementById('scoreboard').getBoundingClientRect();
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), w: innerWidth, overlapsScore: b.top < s.bottom - 1 };
  });
  console.log(name, JSON.stringify(r), JSON.stringify(box));
  await ctx.close();
}
console.log('errors', JSON.stringify(errors));
await browser.close();
