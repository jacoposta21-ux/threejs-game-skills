/**
 * Runs the game with the real CrazyGames HTML5 SDK v3 in its "local" environment
 * (what the SDK uses on localhost) and records every call the SDK itself logs.
 * Part 1 drives the production build (vite preview), part 2 the dev server (test
 * hooks jump straight to a finished painting) to exercise a midgame ad.
 *
 *   curl -o /tmp/cg-sdk.js https://sdk.crazygames.com/crazygames-sdk-v3.js
 *   npm run build && npx vite preview --port 5190 --host 127.0.0.1 &   (and npm run dev on 5188)
 *   PW_CHROMIUM=/path/to/chromium node tools/real-sdk-session.cjs /tmp/cg-sdk.js
 * Output: artifacts/crazygames-sdk-local.log
 */
const { chromium } = require('playwright');
const fs = require('fs');
const sdkFile = process.argv[2] || '/tmp/cg-sdk.js';
const clean = (t) => t.replace(/%c/g, '').replace(/(background-)?color: [^;]+;\s*/g, '').replace(/border-radius[^;]*;|padding[^;]*;/g, '').replace(/\s+/g, ' ').trim().slice(0, 150);

async function session(b, url, steps, log) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const t0 = Date.now();
  const at = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5) + 's';
  // Later routes win in Playwright: block other hosts first, then serve the SDK file.
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { log.push(`${at()} (blocked external request ${new URL(r.request().url()).host})`); r.abort(); });
  await ctx.route('https://sdk.crazygames.com/crazygames-sdk-v3.js', (r) => r.fulfill({ body: fs.readFileSync(sdkFile), contentType: 'application/javascript' }));
  const p = await ctx.newPage();
  p.on('console', (m) => { const t = m.text(); if (t.includes('HTML5 SDK') && !/Set "|Get "|initial data|SafeLocalStorage/.test(t)) log.push(`${at()}   SDK: ${clean(t)}`); else if (/Set "perfect-hue/.test(t)) log.push(`${at()}   SDK: DATA Set "perfect-hue.save" (…)`); });
  p.on('pageerror', (e) => log.push(`${at()} PAGE ERROR ${e.message}`));
  const mark = (s) => log.push(`${at()} >> ${s}`);
  await p.goto(url);
  await p.locator('#loading').waitFor({ state: 'hidden', timeout: 30000 });
  mark(`loading screen gone, SDK environment = ${await p.evaluate(() => window.CrazyGames?.SDK?.environment)}`);
  await steps(p, mark);
  await ctx.close();
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const log = ['# CrazyGames SDK v3 (real script, local environment) — recorded calls', ''];
  log.push('## Part 1 — production build (dist/, vite preview :5190)');
  await session(b, 'http://127.0.0.1:5190/?useLocalSdk=true', async (p, mark) => {
    await p.waitForTimeout(800);
    mark('a new player is already at the table');
    await p.locator('.paint-screen canvas').waitFor({ state: 'visible' });
    mark('open the painting info popup');
    await p.getByRole('button', { name: /About|info/i }).first().click();
    await p.waitForTimeout(1000);
    mark('close the popup (Escape)');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(1000);
    mark('back to the museum (header back button)');
    await p.getByRole('button', { name: /Back|Menu/i }).first().click();
    await p.waitForTimeout(1200);
    mark('end');
  }, log);
  log.push('', '## Part 2 — dev server (:5188), finished painting → Museum (midgame ad)');
  await session(b, 'http://127.0.0.1:5188/?useLocalSdk=true&menu', async (p, mark) => {
    await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
    mark('test hook: jump to a finished painting (finale)');
    await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('finale'));
    await p.locator('.paint-finale').waitFor({ timeout: 20000 });
    await p.waitForTimeout(800);
    mark('test hook: count one painting finished in this session, as a real last stroke does');
    await p.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__.app.paintingsSinceAd = 1));
    mark('save to the museum, then click "See in Museum"');
    await p.getByRole('button', { name: 'Save to Museum' }).click();
    await p.getByRole('button', { name: 'See in Museum' }).click();
    const t = Date.now();
    await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__.snapshot().screen === 'museum', null, { timeout: 120000 });
    mark(`museum reached after ${((Date.now() - t) / 1000).toFixed(1)} s`);
    mark('open a painting from the museum, then go back');
    await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('paint'));
    await p.waitForTimeout(1500);
    await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('museum'));
    await p.waitForTimeout(1000);
    mark('end');
  }, log);
  fs.writeFileSync('artifacts/crazygames-sdk-local.log', log.join('\n') + '\n');
  console.log(log.join('\n'));
  await b.close();
})();
