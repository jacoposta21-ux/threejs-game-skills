/* Shared helpers for SHELL SWITCH level bots (Playwright, drives window.__SHELL__). */
const { chromium } = require('playwright');

async function launch(url = 'http://127.0.0.1:4188/?test=1') {
  const exe = require('fs').existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {};
  const browser = await chromium.launch({ ...exe, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  // GAME_LANG=it etc. runs the bot in another language (bots read flags, not text).
  if (process.env.GAME_LANG) await page.addInitScript((l) => localStorage.setItem('shell-switch-settings-v1', JSON.stringify({ lang: l })), process.env.GAME_LANG);
  await page.goto(url);
  await page.waitForFunction(() => !!window.__SHELL__, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  return { browser, page, errors };
}

function bot(page) {
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const B = {
    ev,
    wait: (ms) => page.waitForTimeout(ms),
    start: (id) => ev((id) => { window.__SHELL__.start(id); window.__SHELL__.game.hud.clearTransient(); }, id),
    pos: () => ev(() => { const p = window.__SHELL__.game.controlled.pos; return [p.x, p.y, p.z]; }),
    host: () => ev(() => window.__SHELL__.game.hostKind),
    flag: (f) => ev((f) => window.__SHELL__.game.flag(f), f),
    state: () => ev(() => window.__SHELL__.game.state),
    step: () => ev(() => window.__SHELL__.game.currentStepIndex()),
    prompts: () => ev(() => { const p = window.__SHELL__.game.currentPrompts; return { e: p.e?.label ?? null, f: p.f?.label ?? null, info: p.info?.label ?? null }; }),
    teleport: (x, z, yaw = 0, y = 0) => ev(([x, z, yaw, y]) => window.__SHELL__.teleport(x, z, yaw, y), [x, z, yaw, y]),
    npc: (id) => ev((id) => { const n = window.__SHELL__.game.npcById.get(id); return n ? [n.ch.pos.x, n.ch.pos.z, n.ch.yaw] : null; }, id),
    /** Close discovery cards so play continues. */
    dismiss: () => ev(() => { const g = window.__SHELL__.game; if (g.menus.screen === 'discover') g.menus.close(); }),
    async press(what, ms = 120) {
      await B.dismiss();
      await ev((w) => window.__SHELL__.press(w), what);
      await page.waitForTimeout(ms);
    },
    async key(code, ms) {
      await ev((c) => window.__SHELL__.key(c, true), code);
      await page.waitForTimeout(ms);
      await ev((c) => window.__SHELL__.key(c, false), code);
    },
    /** Walk (holding W, steering every 80 ms) until within tol of (x,z). */
    possess: async (id) => { await ev((id) => window.__SHELL__.possess(id), id); await page.waitForTimeout(700); await B.dismiss(); },
    face: (x, z) => ev(([x, z]) => window.__SHELL__.lookAt(x, z), [x, z]),
    async walkTo(x, z, tol = 0.6, maxMs = 15000, run = false) {
      const t0 = Date.now();
      await B.dismiss();
      if (run) await ev(() => window.__SHELL__.key('ShiftLeft', true));
      await ev(() => window.__SHELL__.key('KeyW', true));
      let ok = false;
      let last = null;
      let stuck = 0;
      while (Date.now() - t0 < maxMs) {
        const p = await ev(([x, z]) => { window.__SHELL__.lookAt(x, z); const p = window.__SHELL__.game.controlled.pos; return [p.x, p.z]; }, [x, z]);
        const d = Math.hypot(p[0] - x, p[1] - z);
        if (d < tol) { ok = true; break; }
        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.02) stuck += 1; else stuck = 0;
        if (stuck > 12) { await ev(() => { window.__SHELL__.press('jump'); }); stuck = 0; }
        last = p;
        await page.waitForTimeout(80);
      }
      await ev(() => window.__SHELL__.key('KeyW', false));
      if (run) await ev(() => window.__SHELL__.key('ShiftLeft', false));
      await page.waitForTimeout(150);
      return ok;
    },
    async path(points, tol = 0.6) {
      for (const [x, z] of points) if (!(await B.walkTo(x, z, tol))) return false;
      return true;
    },
    async until(fn, arg, ms = 8000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await ev(fn, arg)) return true;
        await page.waitForTimeout(100);
      }
      return false;
    },
    async shot(path) {
      await page.screenshot({ path });
    },
  };
  return B;
}

function check(label, cond, log) {
  log.push(`${cond ? 'PASS' : 'FAIL'} ${label}`);
  return cond;
}

/** Run named routes: node X.cjs [routeName]. */
async function runRoutes(prefix, routes) {
  const OUT = process.env.OUT || '/tmp';
  const { browser, page, errors } = await launch();
  const B = bot(page);
  const log = [];
  const _p = log.push.bind(log);
  log.push = (...a) => { a.forEach((x) => console.log(x)); return _p(...a); };
  for (const [name, fn] of Object.entries(routes)) {
    if (process.argv[2] && process.argv[2] !== name) continue;
    log.push(`--- route ${name}`);
    try { await fn(B, log); } catch (e) { log.push('ERROR ' + e.message); }
    await B.shot(`${OUT}/${prefix}-${name}.png`).catch(() => undefined);
  }
  console.log(errors.slice(0, 10).join('\n') || 'no page errors');
  if (process.env.GAME_LANG && process.env.MISS_OUT) {
    const miss = await page.evaluate(() => (window.__i18nMiss ? window.__i18nMiss() : []));
    require('fs').appendFileSync(process.env.MISS_OUT, miss.join('\n') + '\n');
  }
  console.log(`SUMMARY ${prefix}: ${log.filter((l) => l.startsWith('PASS')).length} pass, ${log.filter((l) => l.startsWith('FAIL') || l.startsWith('ERROR')).length} fail`);
  await browser.close();
}

module.exports = { launch, bot, check, runRoutes };
