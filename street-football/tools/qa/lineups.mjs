// Close-up of each team's three outfield players (their own faces, hair, kit).
// node tools/qa/lineups.mjs <outDir> [baseUrl]
import { chromium } from 'playwright';
import fs from 'node:fs';
const out = process.argv[2] ?? 'artifacts/lineups';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 520, height: 300 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(process.argv[3] ?? 'http://127.0.0.1:5188/?qa=1');
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.phase === 'lobby', null, { timeout: 120000 });
const teams = ['can', 'vrb', 'bkb', 'sth', 'kit', 'rvl'];
for (const id of teams) {
  const res = await page.evaluate(({ id, other }) => {
    const g = window.__RUA10__;
    const h = window.__THREE_GAME_TEST_HOOKS__;
    h.setPausedForScreenshot(true);
    g.applyTeams(id, 'home', other);
    const ps = g.allPlayers.home;
    ps.forEach((c, i) => {
      c.p.holder.visible = true;
      c.p.teleport(0, (i - 1) * 0.9, -Math.PI / 2);
      c.p.anim.stopAll?.();
    });
    h.simulate(0.2, {});
    ps.forEach((c, i) => { c.p.teleport(0, (i - 1) * 0.9, -Math.PI / 2); });
    h.simulate(0.05, {});
    g.camera.position.set(-2.6, 1.55, 0);
    g.camera.lookAt(0, 1.45, 0);
    g.camera.fov = 38;
    g.camera.updateProjectionMatrix();
    g.render();
    return { shot: g.renderer.domElement.toDataURL('image/jpeg', 0.85), names: ps.map((c) => `${c.p.name}:${c.p.look.hair}`) };
  }, { id, other: id === 'vrb' ? 'can' : 'vrb' });
  fs.writeFileSync(`${out}/${id}.jpg`, Buffer.from(res.shot.split(',')[1], 'base64'));
  console.log(id, res.names.join(' '));
}
console.log('errors', JSON.stringify(errors));
await browser.close();
